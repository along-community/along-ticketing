// ALONG - GROUP BOOKING ADMINISTRATION
const $ = id => document.getElementById(id);
const eventSelect = $("event-select");
const attendeeList = $("attendee-list");
const message = $("registration-message");
const requestedEventId = new URLSearchParams(location.search).get("id");

let events = [], registrations = [];
let members = new Map();
let loadedEventId = null;
let loading = false, busy = false;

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
const complete = item => group(item).length === count(item);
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
        /^[0-9a-f-]+\/[0-9a-f-]+\.(jpg|png|webp)$/i.test(path);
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
        $("access-message").hidden = false;
        $("access-message").textContent = "Unable to verify admin access. Please refresh.";
    }
}
function updateControls() {
    const disabled = loading || busy;
    eventSelect.disabled = disabled;
    $("refresh-button").disabled = disabled;
    ["search-attendees", "status-filter", "booking-type-filter", "payment-status-filter"]
        .forEach(id => { $(id).disabled = disabled; });
    const filtered = loadedEventId ? getFilteredRegistrations() : [];
    $("export-button").disabled = disabled || !filtered.length;
    $("export-attendees-button").disabled = disabled ||
        !filtered.some(item => group(item).length);
    attendeeList.querySelectorAll("button").forEach(b => {
        b.disabled = disabled || b.dataset.locked === "true";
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
    if (busy || loading) return;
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
    if (loading) return false;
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
        const canApprove = e.event_type === "free" && complete(item) &&
            item.payment_status === "not_required" && ["open", "closed"].includes(e.status) &&
            new Date(e.event_date).getTime() > Date.now();
        const actions = el("div", "booking-actions");
        actions.append(button("approve-button",
            e.event_type === "paid" ? "Verify Payment & Approve" : isGroup ? "Approve Group" : "Approve Registration",
            () => approveRegistration(item), !canApprove),
            button("reject-button", isGroup ? "Reject Group" : "Reject Registration", () => rejectRegistration(item)));
        card.append(actions);
        if (e.event_type === "paid") card.append(el("p", "booking-action-note",
            "Paid approval is disabled until the payment verification backend is upgraded. Expected amount: " +
            money(bookingAmount(item)) + "."));
        else if (!canApprove) card.append(el("p", "booking-action-note",
            "Approval unavailable: review attendee records and event status."));
    }
    return card;
}
function renderRegistrations() {
    if (!loadedEventId) return;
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
async function viewProof(item) {
    if (busy || loading || !validProof(item)) return;
    const tab = window.open("about:blank", "_blank");
    if (!tab) {
        alert("Allow pop-ups for this website, then try again.");
        return;
    }
    tab.opener = null;
    busy = true;
    updateControls();
    try {
        const { data, error } = await supabaseClient.storage
            .from("payment-proofs").createSignedUrl(item.payment_screenshot_path, 60);
        if (error || !data?.signedUrl) throw new Error("Unable to open payment proof.");
        const url = new URL(data.signedUrl);
        if (url.protocol !== "https:" || url.origin !== new URL(SUPABASE_URL).origin)
            throw new Error("Unexpected storage URL.");
        tab.location.replace(url.href);
    } catch {
        tab.close();
        message.textContent = "Unable to open proof. Check admin storage permissions.";
    } finally {
        busy = false;
        updateControls();
    }
}

// APPROVAL AND REJECTION
async function approveRegistration(item) {
    if (busy || loading || item.status !== "pending") return;
    const e = currentEvent();
    if (!e || e.event_type !== "free" || !complete(item) ||
        item.payment_status !== "not_required" ||
        !["open", "closed"].includes(e.status) || new Date(e.event_date).getTime() <= Date.now()) return;
    if (!confirm("Approve the booking for all " + count(item) + " attendee(s)?")) return;
    await performAction("approve_registration", {
        p_registration_id: item.id, p_payment_reference: null
    });
}
async function rejectRegistration(item) {
    if (busy || loading || item.status !== "pending") return;
    if (!confirm("Reject this booking for all " + count(item) +
        " attendee(s)? All reserved seats will be released. No automatic refund is issued.")) return;
    await performAction("reject_registration", { p_registration_id: item.id });
}
async function performAction(name, args) {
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
    if (busy || loading || !loadedEventId) return;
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
    if (busy || loading || !loadedEventId) return;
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

eventSelect.addEventListener("change", loadRegistrations);
$("search-attendees").addEventListener("input", renderRegistrations);
["status-filter", "booking-type-filter", "payment-status-filter"].forEach(id =>
    $(id).addEventListener("change", renderRegistrations));
$("refresh-button").addEventListener("click", () => loadEvents(eventSelect.value));
$("export-button").addEventListener("click", exportBookings);
$("export-attendees-button").addEventListener("click", exportAttendees);
initialize();
