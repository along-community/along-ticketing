// ALONG - GROUP BOOKING ADMINISTRATION AND PAYMENT VERIFICATION
const $ = id => document.getElementById(id);
const eventSelect = $("event-select");
const attendeeList = $("attendee-list");
const message = $("registration-message");
const requestedEventId = new URLSearchParams(location.search).get("id");

const verificationDialog = $("payment-verification-dialog");
const verificationForm = $("payment-verification-form");
const proofImage = $("verification-proof-preview");
const proofLink = $("verification-open-proof");
const proofContainer = $("verification-proof-preview-container");
const proofButton = $("verification-view-proof");
const receivedAmount = $("verification-received-amount");
const referenceInput = $("verification-reference");
const confirmation = $("verification-confirm-checkbox");
const verificationSubmit = $("verification-submit-button");

let events = [], registrations = [];
let members = new Map();
let loadedEventId = null;
let loading = false, busy = false, requiresRefresh = false;

let verificationItem = null;
let verificationVersion = 0;
let proofLoading = false;
let proofReady = false;
let verificationSubmitting = false;
let verificationBlocked = false;

const currency = new Intl.NumberFormat("en-IN", {
    style: "currency", currency: "INR", minimumFractionDigits: 0,
    maximumFractionDigits: 2
});
const money = value => value == null ? "Not recorded" : currency.format(value);
const label = value => String(value ?? "unknown").replaceAll("_", " ")
    .replace(/\b\w/g, letter => letter.toUpperCase());
const date = value => value ? new Date(value).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata"
}) : "—";
const count = item => Number(item.attendee_count ?? 1);
const people = list => list.reduce((sum, item) => sum + count(item), 0);
const currentEvent = () => events.find(e => e.id === loadedEventId);
const group = item => members.get(item.id) || [];
const complete = item => {
    const quantity = count(item);
    return Number.isSafeInteger(quantity) && quantity >= 1 && quantity <= 100 &&
        group(item).length === quantity &&
        group(item).every((a, i) => Number(a.attendee_number) === i + 1);
};
const active = item => ["pending", "confirmed"].includes(item.status);
const hasProof = item => Boolean(item.payment_submitted_at && item.payment_screenshot_path);

function paymentState(item) {
    if (item.payment_expired_at) return "expired";
    if (item.payment_status === "pending" && hasProof(item)) return "proof_submitted";
    return item.payment_status;
}
function validProof(item) {
    const path = item.payment_screenshot_path;
    return typeof path === "string" && path.startsWith(item.id + "/") &&
        /^[0-9a-f-]+\/[0-9a-f-]+\.(jpg|jpeg|png|webp)$/i.test(path);
}
function bookingAmount(item) {
    if (item.total_amount == null) return null;
    const n = Number(item.total_amount);
    return Number.isFinite(n) && n >= 0 ? n : null;
}
function sumMoney(list) {
    let paise = 0, missing = 0;
    for (const item of list) {
        const amount = bookingAmount(item);
        if (amount === null) missing++;
        else paise += Math.round(amount * 100);
    }
    return money(paise / 100) + (missing ? " + unknown" : "");
}

// Convert exact decimal rupee values to integer paise.
// Reject values smaller than a paise, malformed values and unsafe integers.
function toPaise(value) {
    const text = String(value ?? "").trim();
    if (!/^\d+(?:\.\d{1,2}0*)?$/.test(text)) return null;
    const [whole, fraction = ""] = text.split(".");
    const paise = Number(whole) * 100 + Number((fraction + "00").slice(0, 2));
    return Number.isSafeInteger(paise) && paise >= 0 ? paise : null;
}
function expectedPaise(item) {
    const unit = toPaise(item.unit_price);
    const total = toPaise(item.total_amount);
    const quantity = count(item);
    if (unit === null || total === null || unit <= 0 || total <= 0 ||
        !Number.isSafeInteger(quantity) || quantity < 1 || quantity > 100 ||
        !Number.isSafeInteger(unit * quantity) || unit * quantity !== total) {
        return null;
    }
    return total;
}
function validReference(value) {
    const reference = String(value ?? "").trim();
    return reference.length >= 6 && reference.length <= 100 &&
        !/[\s\u0000-\u001f\u007f-\u009f]/.test(reference);
}
function eventCanApprove(e, item) {
    return Boolean(e && item.event_id === e.id && item.status === "pending" &&
        complete(item) && item.age != null && item.gender &&
        ["open", "closed"].includes(e.status) &&
        new Date(e.event_date).getTime() > Date.now());
}
function canApproveFree(item) {
    const e = currentEvent();
    return eventCanApprove(e, item) && e.event_type === "free" &&
        item.payment_status === "not_required" &&
        (item.unit_price == null || toPaise(item.unit_price) === 0) &&
        (item.total_amount == null || toPaise(item.total_amount) === 0);
}
function canApprovePaid(item) {
    const e = currentEvent();
    const submitted = item.payment_submitted_at
        ? Date.parse(item.payment_submitted_at) : NaN;
    const expires = item.payment_expires_at
        ? Date.parse(item.payment_expires_at) : NaN;

    return eventCanApprove(e, item) && e.event_type === "paid" &&
        item.payment_status === "pending" && !item.payment_expired_at &&
        validProof(item) && Number.isFinite(submitted) &&
        Number.isFinite(expires) && submitted < expires &&
        expectedPaise(item) !== null;
}
function paidApprovalNote(item) {
    if (item.payment_expired_at) return "The unpaid reservation has expired.";
    if (!hasProof(item)) return "Waiting for the customer to submit payment proof.";
    if (!validProof(item)) return "Payment screenshot path is invalid. Contact the Along team.";
    if (expectedPaise(item) === null) return "The saved booking amount is incomplete or inconsistent.";
    if (!complete(item)) return "Individual attendee records are incomplete.";
    return "Review the payment deadline, booking details and event status before approval.";
}

function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
}
function set(id, value) { $(id).textContent = value; }
function detail(cls, name, value) {
    const node = el("div", cls);
    node.append(el("span", "", name), el("strong", "", value ?? "—"));
    return node;
}
function button(cls, title, fn, locked = false) {
    const node = el("button", cls, title);
    node.type = "button";
    node.dataset.locked = String(locked);
    node.addEventListener("click", fn);
    return node;
}

// AUTHENTICATION AND PAGINATED DATA LOADING
async function fetchAll(factory) {
    const result = [];
    const size = 500;
    for (let offset = 0; ; offset += size) {
        const { data, error } = await factory().range(offset, offset + size - 1);
        if (error) throw error;
        result.push(...data);
        if (data.length < size) return result;
    }
}
async function verifyAdmin() {
    const { data, error } = await supabaseClient.auth.getUser();
    if (error || !data?.user) return false;
    const role = await supabaseClient.rpc("is_event_admin");
    return !role.error && role.data === true;
}
async function initialize() {
    try {
        if (!await verifyAdmin()) {
            location.replace("admin-login.html");
            return;
        }
        $("access-message").hidden = true;
        $("registration-admin").hidden = false;
        await loadEvents(requestedEventId);
    } catch {
        $("registration-admin").hidden = true;
        $("access-message").hidden = false;
        $("access-message").textContent = "Unable to verify admin access. Please refresh.";
    }
}
function updateControls() {
    const disabled = loading || busy || verificationItem !== null;
    eventSelect.disabled = disabled;
    $("refresh-button").disabled = disabled;
    ["search-attendees", "status-filter", "booking-type-filter", "payment-status-filter"]
        .forEach(id => { $(id).disabled = disabled; });
    const filtered = loadedEventId ? getFilteredRegistrations() : [];
    $("export-button").disabled = disabled || requiresRefresh || !filtered.length;
    $("export-attendees-button").disabled = disabled || requiresRefresh ||
        !filtered.some(item => group(item).length);
    attendeeList.querySelectorAll("button").forEach(b => {
        b.disabled = disabled || requiresRefresh || b.dataset.locked === "true";
    });
    attendeeList.setAttribute("aria-busy", String(loading));
}
function clearRecords() {
    registrations = [];
    members = new Map();
    loadedEventId = null;
    attendeeList.replaceChildren();
    $("registration-results-summary").hidden = true;
    $("registration-empty-state").hidden = true;
    updateStatistics();
}
async function loadEvents(preferredId = eventSelect.value) {
    if (busy || loading || verificationItem !== null) return;
    loading = true;
    updateControls();
    message.textContent = "Loading events...";
    try {
        events = await fetchAll(() => supabaseClient.from("events")
            .select("id,title,event_type,price,capacity,status,event_date,max_attendees_per_booking")
            .order("event_date", { ascending: false }).order("id"));
        eventSelect.replaceChildren(new Option("Select an event", ""));
        events.forEach(e => eventSelect.add(new Option(e.title + " — " + e.status, e.id)));
        eventSelect.value = events.some(e => e.id === preferredId)
            ? preferredId : events[0]?.id || "";
    } catch (error) {
        clearRecords();
        message.textContent = "Unable to load events: " + error.message;
        return;
    } finally {
        loading = false;
        updateControls();
    }
    await loadRegistrations();
}
async function loadRegistrations() {
    if (loading || verificationItem !== null) return false;
    loading = true;
    clearRecords();
    updateControls();
    const selectedId = eventSelect.value;
    try {
        if (!selectedId) {
            message.textContent = "Please select an event.";
            return true;
        }
        message.textContent = "Loading bookings and attendees...";
        const rows = await fetchAll(() => supabaseClient.from("registrations")
            .select("id,event_id,full_name,email,phone,age,gender,is_community_member,status,payment_status,payment_reference,created_at,approved_at,approved_by,attendee_count,unit_price,total_amount,payment_screenshot_path,payment_submitted_at,payment_expires_at,payment_expired_at")
            .eq("event_id", selectedId).order("created_at", { ascending: false }).order("id"));
        // Fetch individual members separately; no payment access tokens are requested.
        const map = new Map();
        for (let i = 0; i < rows.length; i += 50) {
            const ids = rows.slice(i, i + 50).map(r => r.id);
            const batch = await fetchAll(() => supabaseClient.from("registration_attendees")
                .select("id,registration_id,attendee_number,full_name,age,gender,is_primary")
                .in("registration_id", ids).order("registration_id").order("attendee_number").order("id"));
            for (const member of batch) {
                if (!map.has(member.registration_id)) map.set(member.registration_id, []);
                map.get(member.registration_id).push(member);
            }
        }
        registrations = rows;
        members = map;
        loadedEventId = selectedId;
        requiresRefresh = false;
        updateStatistics();
        renderRegistrations();
        message.textContent = "Updated " + date(new Date().toISOString());
        return true;
    } catch (error) {
        clearRecords();
        message.textContent = "Unable to load bookings: " + error.message;
        return false;
    } finally {
        loading = false;
        updateControls();
    }
}

// EVENT STATISTICS (UNFILTERED)
function updateStatistics() {
    const e = currentEvent();
    const pending = people(registrations.filter(r => r.status === "pending"));
    const confirmed = people(registrations.filter(r => r.status === "confirmed"));
    const rejected = people(registrations.filter(r => r.status === "rejected"));
    const reserved = pending + confirmed;
    const capacity = Number(e?.capacity || 0);
    set("total-count", registrations.length);
    set("individual-booking-count", registrations.filter(r => count(r) === 1).length);
    set("group-booking-count", registrations.filter(r => count(r) > 1).length);
    set("total-attendee-count", reserved);
    set("pending-count", pending);
    set("confirmed-count", confirmed);
    set("rejected-count", rejected);
    set("available-count", e ? Math.max(0, capacity - reserved) : "—");

    $("selected-event-details").hidden = !e;
    $("capacity-overview").hidden = !e;
    $("payment-overview").hidden = e?.event_type !== "paid";
    if (!e) return;
    set("selected-event-type", label(e.event_type));
    set("selected-event-price", e.event_type === "free" ? "Free" : money(e.price));
    set("selected-event-group-limit", e.max_attendees_per_booking);
    set("selected-event-status", label(e.status));
    set("reserved-seat-count", reserved);
    set("event-capacity-count", capacity);
    const pct = capacity ? 100 * reserved / capacity : 0;
    const confirmedPct = capacity ? Math.min(100, 100 * confirmed / capacity) : 0;
    const pendingPct = capacity ? Math.min(100 - confirmedPct, 100 * pending / capacity) : 0;
    set("capacity-percentage", Math.round(pct) + "%");
    $("capacity-confirmed-bar").style.width = confirmedPct + "%";
    $("capacity-pending-bar").style.width = pendingPct + "%";
    $("capacity-progress-track").setAttribute("aria-valuenow", String(Math.min(100, Math.round(pct))));
    set("total-booking-value", sumMoney(registrations.filter(active)));
    set("verified-payment-value", sumMoney(registrations.filter(r => r.payment_status === "verified")));
    set("pending-payment-value", sumMoney(registrations.filter(r =>
        r.status === "pending" && r.payment_status === "pending")));
}

// SEARCH AND FILTER
function getFilteredRegistrations() {
    const q = $("search-attendees").value.trim().toLowerCase();
    const status = $("status-filter").value;
    const type = $("booking-type-filter").value;
    const payment = $("payment-status-filter").value;
    return registrations.filter(r => {
        const searchable = [r.id, r.full_name, r.email, r.phone,
            ...group(r).map(a => a.full_name)];
        return searchable.some(v => String(v ?? "").toLowerCase().includes(q)) &&
            (status === "all" || r.status === status) &&
            (type === "all" || (count(r) > 1 ? "group" : "individual") === type) &&
            (payment === "all" || paymentState(r) === payment);
    });
}

// RENDER BOOKINGS AND MEMBERS
function renderMembers(item) {
    const details = el("details", "group-attendees-section");
    const list = el("div", "group-attendees-list");
    details.append(el("summary", "", "View All Attendees (" + count(item) + ")"), list);
    for (const member of group(item)) {
        const clone = $("group-attendee-template").content.cloneNode(true);
        clone.querySelector(".member-number").textContent = member.attendee_number;
        clone.querySelector(".member-name").textContent = member.full_name;
        clone.querySelector(".member-age").textContent = "Age: " + member.age;
        clone.querySelector(".member-gender").textContent = label(member.gender);
        clone.querySelector(".member-primary-badge").hidden = !member.is_primary;
        list.append(clone);
    }
    if (!complete(item)) list.append(el("p", "booking-action-note",
        "Attendee records incomplete (" + group(item).length + "/" + count(item) +
        "). Legacy or missing records need review."));
    return details;
}
function renderCard(item) {
    const e = currentEvent();
    const isGroup = count(item) > 1;
    const card = el("article", "booking-card" + (isGroup ? " group-booking-card" : ""));
    const header = el("div", "booking-header");
    const main = el("div", "booking-header-main");
    const badges = el("div", "booking-header-badges");
    badges.append(el("span", "booking-type-badge", isGroup ? "Group Booking" : "Individual Booking"));
    main.append(badges, el("h2", "", item.full_name),
        el("p", "booking-subtitle", count(item) + (isGroup ? " people" : " person") + " · Primary attendee"),
        el("p", "booking-id", "Booking ID: " + item.id));
    header.append(main, el("span", "booking-status status-" + item.status, label(item.status)));
    card.append(header);
    const fields = el("div", "booking-details");
    for (const [name, value] of [
        ["Email", item.email], ["WhatsApp", item.phone], ["Primary age", item.age],
        ["Primary gender", label(item.gender)],
        ["Along member", item.is_community_member == null ? "—" : item.is_community_member ? "Yes" : "No"],
        ["Registered", date(item.created_at)], ["Approved", date(item.approved_at)],
        ["Approved by (ID)", item.approved_by], ["Payment reference", item.payment_reference]
    ]) fields.append(detail("booking-detail-item", name, value));
    const state = paymentState(item);
    const paymentField = el("div", "booking-detail-item");
    paymentField.append(el("span", "", "Payment status"),
        el("strong", "payment-status payment-" + state.replaceAll("_", "-"), label(state)));
    fields.append(paymentField);
    card.append(fields);
    const amounts = el("div", "booking-payment-summary");
    amounts.append(detail("booking-payment-item", "Attendees", count(item)),
        detail("booking-payment-item", "Per person", money(item.unit_price)),
        detail("booking-payment-item total", "Total amount", money(bookingAmount(item))));
    card.append(amounts, renderMembers(item));

    if (e.event_type === "paid") {
        const proof = el("div", "payment-proof-info");
        proof.append(el("p", "", hasProof(item) ? "Payment proof submitted: " + date(item.payment_submitted_at)
            : state === "expired" ? "Unpaid reservation expired." : "No payment screenshot recorded."));
        if (validProof(item)) proof.append(button("view-proof-button", "View Payment Screenshot",
            () => viewProof(item)));
        card.append(proof);
    }

    if (item.status === "pending") {
        const canApprove = e.event_type === "paid"
            ? canApprovePaid(item) : canApproveFree(item);
        const actions = el("div", "booking-actions");
        actions.append(button("approve-button",
            e.event_type === "paid" ? "Verify Payment & Approve" : isGroup ? "Approve Group" : "Approve Registration",
            () => approveRegistration(item), !canApprove),
            button("reject-button", isGroup ? "Reject Group" : "Reject Registration", () => rejectRegistration(item)));
        card.append(actions);

        if (e.event_type === "paid") {
            card.append(el("p", "booking-action-note", canApprove
                ? "Review the submitted payment and verify the full booking amount."
                : paidApprovalNote(item)));
        } else if (!canApprove) {
            card.append(el("p", "booking-action-note",
                "Approval unavailable: review attendee records and event status."));
        }
    }

    // TICKET MANAGEMENT — for confirmed bookings only.
    if (item.status === "confirmed") {
        const actions = el("div", "booking-actions");
        actions.append(button("approve-button", "View Tickets", () => {
            if (busy || loading || requiresRefresh || verificationItem !== null) return;
            location.assign("ticket-preview.html?id=" + encodeURIComponent(item.id));
        }));
        card.append(actions);
    }

    return card;
}
function renderRegistrations() {
    if (!loadedEventId || verificationItem !== null) return;
    const filtered = getFilteredRegistrations();
    attendeeList.replaceChildren();
    $("registration-results-summary").hidden = false;
    $("registration-empty-state").hidden = filtered.length > 0;
    set("visible-booking-count", filtered.length);
    set("visible-attendee-count", people(filtered));
    filtered.forEach(item => attendeeList.append(renderCard(item)));
    updateControls();
}

// PRIVATE PAYMENT PROOF (SHORT-LIVED SIGNED URL)
// Only authenticate through Supabase; never expose a service-role key.
async function getSignedProofUrl(item) {
    if (!validProof(item)) throw new Error("Invalid screenshot path.");
    const { data, error } = await supabaseClient.storage
        .from("payment-proofs").createSignedUrl(item.payment_screenshot_path, 60);
    if (error || !data?.signedUrl) throw new Error("Unable to open payment proof.");
    const url = new URL(data.signedUrl);
    if (url.protocol !== "https:" || url.origin !== new URL(SUPABASE_URL).origin ||
        !url.pathname.startsWith("/storage/v1/object/sign/payment-proofs/")) {
        throw new Error("Unexpected storage URL.");
    }
    return url.href;
}
async function viewProof(item) {
    if (busy || loading || verificationItem !== null || !validProof(item)) return;
    const tab = window.open("about:blank", "_blank");
    if (!tab) {
        alert("Allow pop-ups for this website, then try again.");
        return;
    }
    tab.opener = null;
    busy = true;
    updateControls();
    try {
        const url = await getSignedProofUrl(item);
        if (!tab.closed) tab.location.replace(url);
    } catch {
        tab.close();
        message.textContent = "Unable to open proof. Check admin storage permissions.";
    } finally {
        busy = false;
        updateControls();
    }
}

// PAYMENT VERIFICATION DIALOG
function verificationMessage(id, text = "", state = "") {
    $(id).textContent = text;
    if (state) $(id).dataset.state = state;
    else delete $(id).dataset.state;
}
function clearProofPreview() {
    proofImage.onload = null;
    proofImage.onerror = null;
    proofImage.removeAttribute("src");
    proofLink.removeAttribute("href");
    proofLink.hidden = true;
    proofContainer.hidden = true;
    proofReady = false;
}
function updateVerificationControls() {
    const item = verificationItem;
    const entered = toPaise(receivedAmount.value);
    const expected = item ? expectedPaise(item) : null;
    const ready = Boolean(item && !busy && !loading && !requiresRefresh && !verificationBlocked &&
        !verificationSubmitting && proofReady && !proofLoading &&
        canApprovePaid(item) && expected !== null && entered === expected &&
        validReference(referenceInput.value) && confirmation.checked);

    verificationSubmit.disabled = !ready;
    proofButton.disabled = !item || proofLoading || verificationSubmitting || verificationBlocked;
    receivedAmount.disabled = verificationSubmitting || verificationBlocked;
    referenceInput.disabled = verificationSubmitting || verificationBlocked;
    confirmation.disabled = verificationSubmitting || verificationBlocked;
    $("verification-close-button").disabled = verificationSubmitting;
    $("verification-cancel-button").disabled = verificationSubmitting;
    verificationSubmit.textContent = verificationSubmitting
        ? "Verifying Payment..." : "Verify Payment & Approve Booking";
    proofButton.textContent = proofLoading ? "Loading Screenshot..."
        : proofReady ? "Reload Payment Screenshot" : "View Payment Screenshot";
}
function resetVerification() {
    verificationVersion++;
    verificationItem = null;
    proofLoading = false;
    verificationSubmitting = false;
    verificationBlocked = false;
    clearProofPreview();
    verificationForm.reset();
    verificationMessage("verification-form-message");
    verificationMessage("verification-proof-message");
    set("verification-event-name", "—");
    set("verification-attendee-name", "—");
    set("verification-booking-id", "—");
    set("verification-quantity", "—");
    set("verification-unit-price", "—");
    set("verification-expected-amount", "₹0");
    set("verification-proof-submitted-at", "");
    updateVerificationControls();
    updateControls();
}
function closeVerification() {
    if (verificationSubmitting) return;
    if (verificationDialog.open) verificationDialog.close();
    resetVerification();
}
function openVerification(item) {
    if (busy || loading || requiresRefresh || verificationItem !== null || !canApprovePaid(item)) {
        message.textContent = "Payment verification is unavailable. Refresh and review the booking.";
        return;
    }
    resetVerification();
    verificationItem = item;
    set("verification-event-name", currentEvent().title);
    set("verification-attendee-name", item.full_name);
    set("verification-booking-id", item.id);
    set("verification-quantity", count(item));
    set("verification-unit-price", money(item.unit_price));
    set("verification-expected-amount", money(expectedPaise(item) / 100));
    set("verification-proof-submitted-at",
        "Submitted: " + date(item.payment_submitted_at));
    updateControls();
    updateVerificationControls();

    try {
        verificationDialog.showModal();
    } catch {
        resetVerification();
        message.textContent = "Unable to open verification. Refresh or use an up-to-date browser.";
    }
}

async function loadProofInDialog() {
    const item = verificationItem;
    if (!item || !verificationDialog.open || proofLoading ||
        verificationSubmitting || verificationBlocked) return;

    const version = ++verificationVersion;
    proofLoading = true;
    clearProofPreview();
    verificationMessage("verification-proof-message", "Loading private screenshot...");
    updateVerificationControls();

    const isCurrent = () => verificationDialog.open &&
        verificationVersion === version && verificationItem === item;

    const fail = () => {
        if (!isCurrent()) return;
        clearProofPreview();
        proofLoading = false;
        verificationMessage("verification-proof-message",
            "Unable to display the screenshot. Retry or check admin storage access.", "error");
        updateVerificationControls();
    };

    try {
        const url = await getSignedProofUrl(item);
        if (!isCurrent()) return;

        proofImage.onload = () => {
            if (!isCurrent()) return;
            if (!proofImage.naturalWidth) {
                fail();
                return;
            }
            proofImage.onload = null;
            proofImage.onerror = null;
            proofReady = true;
            proofLoading = false;
            proofLink.href = url;
            proofLink.hidden = false;
            proofContainer.hidden = false;
            verificationMessage("verification-proof-message",
                "Screenshot loaded. Check actual payment in the Along account. Reload if the temporary full-size link expires.",
                "success");
            updateVerificationControls();
        };
        proofImage.onerror = fail;
        proofImage.src = url;
    } catch {
        fail();
    }
}

async function submitVerification(event) {
    event.preventDefault();
    const item = verificationItem;
    if (!item || !verificationDialog.open || busy || loading || requiresRefresh ||
        verificationSubmitting || verificationBlocked) return;

    const expected = expectedPaise(item);
    const entered = toPaise(receivedAmount.value);
    const reference = referenceInput.value.trim();

    if (!canApprovePaid(item)) {
        verificationMessage("verification-form-message",
            "This booking is no longer eligible. Close the popup and refresh.", "error");
        return;
    }
    if (!proofReady || proofLoading) {
        verificationMessage("verification-form-message", "Load the payment screenshot first.", "error");
        return;
    }
    if (expected === null || entered !== expected) {
        verificationMessage("verification-form-message",
            "Actual received amount must equal the saved booking total.", "error");
        return;
    }
    if (!validReference(reference)) {
        verificationMessage("verification-form-message",
            "Enter a valid transaction reference without spaces.", "error");
        return;
    }
    if (!confirmation.checked || !verificationForm.checkValidity()) {
        verificationMessage("verification-form-message",
            "Confirm that the full payment was received.", "error");
        return;
    }

    verificationSubmitting = true;
    busy = true;
    updateControls();
    updateVerificationControls();
    verificationMessage("verification-form-message", "Verifying payment and confirming all attendees...");

    try {
        const { data, error } = await supabaseClient.rpc("approve_group_registration", {
            p_registration_id: item.id,
            p_payment_reference: reference,
            p_verified_amount: entered / 100
        });
        if (error || !data?.success) throw error || new Error("Approval not confirmed.");

        const approvedCount = count(item);
        verificationSubmitting = false;
        closeVerification();
        const refreshed = await loadRegistrations();
        message.textContent = refreshed
            ? "Payment verified. Booking confirmed for " + approvedCount + " attendee(s)."
            : "Payment approval was confirmed, but refresh failed. Refresh before taking another action.";
    } catch (error) {
        requiresRefresh = true;
        if (verificationItem === item) {
            verificationBlocked = true;
            verificationMessage("verification-form-message",
                "Approval not confirmed: " + (error?.message || "Unknown error") +
                ". Close the popup and refresh before retrying.", "error");
        } else {
            message.textContent = "Refresh the booking list before taking another action.";
        }
    } finally {
        verificationSubmitting = false;
        busy = false;
        updateVerificationControls();
        updateControls();
    }
}

// APPROVAL AND REJECTION
async function approveRegistration(item) {
    if (busy || loading || requiresRefresh || verificationItem !== null || item.status !== "pending") return;
    const e = currentEvent();
    if (!e) return;
    if (e.event_type === "paid") {
        openVerification(item);
        return;
    }
    if (!canApproveFree(item)) return;
    if (!confirm("Approve the booking for all " + count(item) + " attendee(s)?")) return;
    await performAction("approve_registration", {
        p_registration_id: item.id, p_payment_reference: null
    });
}
async function rejectRegistration(item) {
    if (busy || loading || requiresRefresh || verificationItem !== null || item.status !== "pending") return;
    if (!confirm("Reject this booking for all " + count(item) +
        " attendee(s)? All reserved seats will be released. No automatic refund is issued. " +
        "If money was received, coordinate a manual refund.")) return;
    await performAction("reject_registration", { p_registration_id: item.id });
}
async function performAction(name, args) {
    if (busy || loading || requiresRefresh || verificationItem !== null) return;
    busy = true;
    updateControls();
    message.textContent = "Processing...";
    try {
        const { data, error } = await supabaseClient.rpc(name, args);
        if (error || !data?.success) throw error || new Error("Action not confirmed.");
        const refreshed = await loadRegistrations();
        if (refreshed) message.textContent = "Booking updated successfully.";
        else message.textContent = "Booking updated, but refresh failed. Refresh before taking another action.";
    } catch (error) {
        requiresRefresh = true;
        message.textContent = "Action not confirmed: " + error.message + " Refresh before retrying.";
    } finally {
        busy = false;
        updateControls();
    }
}

// CSV EXPORT (FILTERED BOOKINGS)
function csvCell(value) {
    let text = String(value ?? "");
    if (/^[\s\uFEFF]*[=+\-@]/.test(text) || /^[\t\r\n]/.test(text)) text = "'" + text;
    return '"' + text.replace(/"/g, '""') + '"';
}
function saveCsv(name, headers, rows) {
    if (!rows.length) { alert("No records to export."); return; }
    const csv = [headers, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF", csv], { type: "text/csv;charset=utf-8;" }));
    const a = el("a");
    a.href = url; a.download = name + "-" + loadedEventId + ".csv";
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function exportBookings() {
    if (busy || loading || requiresRefresh || verificationItem !== null || !loadedEventId) return;
    const rows = getFilteredRegistrations();
    saveCsv("along-bookings", [
        "Booking ID","Primary Name","Email","Phone","Primary Age","Primary Gender",
        "Along Member","Attendee Count","Stored Attendee Records","Unit Price (INR)",
        "Total Amount (INR)","Booking Status","Payment Status","Proof Submitted At",
        "Verified Reference","Registered At (IST)","Approved At (IST)","Approved By"
    ], rows.map(r => [r.id,r.full_name,r.email,r.phone,r.age,r.gender,r.is_community_member,
        count(r),group(r).length,r.unit_price,r.total_amount,r.status,paymentState(r),
        date(r.payment_submitted_at),r.payment_reference,date(r.created_at),date(r.approved_at),r.approved_by]));
}
function exportAttendees() {
    if (busy || loading || requiresRefresh || verificationItem !== null || !loadedEventId) return;
    const bookings = getFilteredRegistrations();
    if (bookings.some(r => !complete(r)) &&
        !confirm("Some bookings have missing individual records. Export only the stored attendee records?")) return;
    const rows = bookings.flatMap(r => group(r).map(a => [r.id,a.id,a.attendee_number,
        a.full_name,a.age,a.gender,a.is_primary,r.full_name,r.email,r.phone,r.status,paymentState(r)]));
    saveCsv("along-attendees", [
        "Booking ID","Attendee ID","Attendee Number","Attendee Name","Age","Gender",
        "Primary Attendee","Booking Contact Name","Booking Contact Email","Booking Contact Phone",
        "Booking Status","Payment Status"
    ], rows);
}

function onVerificationInputsChanged() {
    if (!verificationItem || verificationSubmitting || verificationBlocked) return;
    const expected = expectedPaise(verificationItem);
    const entered = toPaise(receivedAmount.value);
    const reference = referenceInput.value.trim();

    if (receivedAmount.value !== "" && entered !== expected) {
        verificationMessage("verification-form-message",
            "Actual received amount must match " + money(expected / 100) + ".", "error");
    } else if (reference && /[\s\u0000-\u001f\u007f-\u009f]/.test(reference)) {
        verificationMessage("verification-form-message",
            "Transaction reference must not contain whitespace.", "error");
    } else {
        verificationMessage("verification-form-message");
    }
    updateVerificationControls();
}

// EVENT LISTENERS
eventSelect.addEventListener("change", loadRegistrations);
$("search-attendees").addEventListener("input", renderRegistrations);
["status-filter", "booking-type-filter", "payment-status-filter"].forEach(id =>
    $(id).addEventListener("change", renderRegistrations));
$("refresh-button").addEventListener("click", () => loadEvents(eventSelect.value));
$("export-button").addEventListener("click", exportBookings);
$("export-attendees-button").addEventListener("click", exportAttendees);

proofButton.addEventListener("click", loadProofInDialog);
verificationForm.addEventListener("submit", submitVerification);
receivedAmount.addEventListener("input", onVerificationInputsChanged);
referenceInput.addEventListener("input", onVerificationInputsChanged);
confirmation.addEventListener("change", updateVerificationControls);
$("verification-close-button").addEventListener("click", closeVerification);
$("verification-cancel-button").addEventListener("click", closeVerification);
verificationDialog.addEventListener("cancel", event => {
    event.preventDefault();
    closeVerification();
});
verificationDialog.addEventListener("close", () => {
    if (!verificationDialog.open && verificationItem !== null) resetVerification();
});

initialize();
