
// ALONG - ADMIN REGISTRATION MANAGEMENT

const eventSelect = document.getElementById("event-select");
const attendeeList = document.getElementById("attendee-list");
const searchInput = document.getElementById("search-attendees");
const statusFilter = document.getElementById("status-filter");
const message = document.getElementById("registration-message");
const refreshButton = document.getElementById("refresh-button");
const exportButton = document.getElementById("export-button");

const requestedEventId = new URLSearchParams(
    window.location.search
).get("id");

let events = [];
let registrations = [];
let loadedEventId = null;
let busy = false;
let loading = false;

// SAFE ELEMENT CREATION

function makeElement(tag, className, text) {

    const element = document.createElement(tag);

    if (className) element.className = className;

    if (text !== undefined) {
        element.textContent = text;
    }

    return element;
}

// VERIFY ADMIN ACCESS

async function initialize() {

    try {

        const { data, error } =
            await supabaseClient.auth.getUser();

        if (error || !data.user) {
            window.location.replace("admin-login.html");
            return;
        }

        const { data: allowed, error: roleError } =
            await supabaseClient.rpc("is_event_admin");

        if (roleError || allowed !== true) {
            window.location.replace("admin-login.html");
            return;
        }

        document.getElementById("access-message")
            .hidden = true;

        document.getElementById("registration-admin")
            .hidden = false;

        await loadEvents();

    } catch (error) {

        document.getElementById("access-message")
            .textContent = "Unable to verify admin access.";

    }
}

// LOAD ALL RECORDS IN PAGES

async function fetchAll(queryFactory) {

    const records = [];
    const pageSize = 500;
    let offset = 0;

    while (true) {

        const { data, error } = await queryFactory()
            .range(offset, offset + pageSize - 1);

        if (error) throw error;

        records.push(...data);

        if (data.length < pageSize) break;

        offset += pageSize;
    }

    return records;
}

// LOAD EVENTS

async function loadEvents() {

    try {

        events = await fetchAll(() =>
            supabaseClient
                .from("events")
                .select("id,title,event_type,price,capacity,status,event_date")
                .order("event_date", { ascending: false })
                .order("id")
        );

        eventSelect.replaceChildren(
            new Option("Select an event", "")
        );

        events.forEach(event => {

            eventSelect.appendChild(
                new Option(
                    event.title + " — " + event.status,
                    event.id
                )
            );

        });

        if (events.some(event => event.id === requestedEventId)) {

            eventSelect.value = requestedEventId;

        } else if (events.length) {

            eventSelect.value = events[0].id;

        }

        await loadRegistrations();

    } catch (error) {

        message.textContent =
            "Unable to load events: " + error.message;

    }
}

// CONTROL BUTTONS

function updateControls() {

    eventSelect.disabled = busy || loading;
    refreshButton.disabled = busy || loading;

    exportButton.disabled =
        busy || loading ||
        !loadedEventId ||
        !registrations.length;

    attendeeList.querySelectorAll("button")
        .forEach(button => {
            button.disabled = busy || loading;
        });
}

// LOAD REGISTRATIONS

async function loadRegistrations() {

    if (loading) return;

    loading = true;

    registrations = [];
    loadedEventId = null;

    attendeeList.replaceChildren();

    updateStatistics();
    updateControls();

    const selectedId = eventSelect.value;

    if (!selectedId) {

        loading = false;
        message.textContent = "Please select an event.";
        updateControls();
        return;

    }

    message.textContent = "Loading registrations...";

    try {

        registrations = await fetchAll(() =>
            supabaseClient
                .from("registrations")
                .select("*")
                .eq("event_id", selectedId)
                .order("created_at", { ascending: false })
                .order("id")
        );

        loadedEventId = selectedId;

        updateStatistics();
        renderRegistrations();

    } catch (error) {

        message.textContent =
            "Unable to load registrations: " + error.message;

    } finally {

        loading = false;
        updateControls();

    }
}

// UPDATE STATISTICS

function updateStatistics() {

    const pending = registrations.filter(
        item => item.status === "pending"
    ).length;

    const confirmed = registrations.filter(
        item => item.status === "confirmed"
    ).length;

    const rejected = registrations.filter(
        item => item.status === "rejected"
    ).length;

    const event = events.find(
        item => item.id === loadedEventId
    );

    document.getElementById("total-count")
        .textContent = registrations.length;

    document.getElementById("pending-count")
        .textContent = pending;

    document.getElementById("confirmed-count")
        .textContent = confirmed;

    document.getElementById("rejected-count")
        .textContent = rejected;

    document.getElementById("available-count")
        .textContent = event
            ? Math.max(0, event.capacity - pending - confirmed)
            : "—";
}

// FORMAT DATE

function formatDate(value) {

    if (!value) return "Not recorded";

    return new Date(value).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata"
    });
}

// SEARCH AND FILTER

function getFilteredRegistrations() {

    const search = searchInput.value.trim().toLowerCase();
    const status = statusFilter.value;

    return registrations.filter(item => {

        const matchesSearch = [
            item.full_name,
            item.email,
            item.phone
        ].some(value =>
            String(value || "").toLowerCase().includes(search)
        );

        const matchesStatus =
            status === "all" || item.status === status;

        return matchesSearch && matchesStatus;

    });
}

// RENDER ATTENDEE CARDS

function renderRegistrations() {

    if (!loadedEventId) return;

    const filtered = getFilteredRegistrations();

    attendeeList.replaceChildren();

    message.textContent =
        `Showing ${filtered.length} of ${registrations.length} registrations`;

    if (!filtered.length) {

        attendeeList.appendChild(
            makeElement("p", "empty-state", "No registrations found.")
        );

        return;
    }

    filtered.forEach(item => {

        const card = makeElement("article", "attendee-card");
        const header = makeElement("div", "attendee-header");

        header.append(
            makeElement("h2", "", item.full_name),
            makeElement(
                "span",
                "attendee-status status-" + item.status,
                item.status.toUpperCase()
            )
        );

        const details = makeElement("div", "attendee-details");

        const fields = [
            ["Email", item.email],
            ["WhatsApp", item.phone],
            ["Age", item.age ?? "Not provided"],
            ["Gender", item.gender || "Not provided"],
            ["Along Member",
                item.is_community_member === true ? "Yes" :
                item.is_community_member === false ? "No" :
                "Not provided"
            ],
            ["Payment", item.payment_status],
            ["Payment Reference", item.payment_reference || "—"],
            ["Registered", formatDate(item.created_at)],
            ["Approved", formatDate(item.approved_at)],
            ["Approved By", item.approved_by || "—"]
        ];

        fields.forEach(([label, value]) => {

            details.appendChild(
                makeElement("p", "", label + ": " + value)
            );

        });

        card.append(header, details);

        if (item.status === "pending") {

            const actions = makeElement("div", "attendee-actions");

            const selectedEvent = events.find(
                event => event.id === item.event_id
            );

            const approve = makeElement(
                "button",
                "approve-button",
                selectedEvent?.event_type === "paid"
                    ? "Verify Payment & Approve"
                    : "Approve Registration"
            );

            approve.addEventListener("click", () => {
                approveRegistration(item);
            });

            const reject = makeElement(
                "button",
                "reject-button",
                "Reject"
            );

            reject.addEventListener("click", () => {
                rejectRegistration(item);
            });

            actions.append(approve, reject);
            card.appendChild(actions);

        }

        attendeeList.appendChild(card);

    });

    updateControls();
}

// APPROVE REGISTRATION

async function approveRegistration(item) {

    if (busy || loading) return;

    const event = events.find(
        event => event.id === item.event_id
    );

    if (!event) return;

    let paymentReference = null;

    if (event.event_type === "paid") {

        paymentReference = window.prompt(
            "Verify the actual payment of ₹" + event.price +
            " in your bank or UPI account first.\n\n" +
            "Enter the verified transaction reference:"
        );

        if (paymentReference === null) return;

        paymentReference = paymentReference.trim();

        if (
            paymentReference.length < 6 ||
            paymentReference.length > 100
        ) {

            alert("Enter a valid payment reference.");
            return;

        }
    }

    if (!window.confirm(
        "Confirm registration for " + item.full_name +
        (event.event_type === "paid"
            ? " and certify that payment has been received?"
            : "?")
    )) return;

    await performAction("approve_registration", {
        p_registration_id: item.id,
        p_payment_reference: paymentReference
    });
}

// REJECT REGISTRATION

async function rejectRegistration(item) {

    if (busy || loading) return;

    if (!window.confirm(
        "Reject registration for " + item.full_name +
        "? This releases the reserved seat. " +
        "No automatic refund will be issued."
    )) return;

    await performAction("reject_registration", {
        p_registration_id: item.id
    });
}

// EXECUTE ADMIN ACTION

async function performAction(functionName, parameters) {

    busy = true;
    updateControls();

    message.textContent = "Processing...";

    try {

        const { data, error } =
            await supabaseClient.rpc(
                functionName,
                parameters
            );

        if (error) throw error;

        if (!data?.success) {
            throw new Error("Action could not be completed.");
        }

        await loadRegistrations();

        alert("Registration updated successfully.");

    } catch (error) {

        message.textContent =
            "Action failed: " + error.message;

    } finally {

        busy = false;
        updateControls();

    }
}

// PROTECT CSV CELLS FROM FORMULA INJECTION

function csvCell(value) {

    let text = String(value ?? "");

    if (/^[\s\uFEFF]*[=+\-@]/.test(text) ||
        /^[\t\r\n]/.test(text)) {

        text = "'" + text;

    }

    return '"' + text.replace(/"/g, '""') + '"';
}

// EXPORT ATTENDEES TO CSV

function exportRegistrations() {

    if (busy || loading || !loadedEventId) return;

    const filtered = getFilteredRegistrations();

    if (!filtered.length) {
        alert("No registrations to export.");
        return;
    }

    const headers = [
        "Registration ID",
        "Full Name",
        "Email",
        "Phone",
        "Age",
        "Gender",
        "Community Member",
        "Registration Status",
        "Payment Status",
        "Payment Reference",
        "Registered At",
        "Approved At",
        "Approved By"
    ];

    const rows = filtered.map(item => [
        item.id,
        item.full_name,
        item.email,
        item.phone,
        item.age,
        item.gender,
        item.is_community_member,
        item.status,
        item.payment_status,
        item.payment_reference,
        formatDate(item.created_at),
        formatDate(item.approved_at),
        item.approved_by
    ]);

    const csv = [headers, ...rows]
        .map(row => row.map(csvCell).join(","))
        .join("\r\n");

    const blob = new Blob(
        ["\uFEFF", csv],
        { type: "text/csv;charset=utf-8;" }
    );

    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");

    link.href = url;
    link.download = "along-registrations-" + loadedEventId + ".csv";

    document.body.appendChild(link);
    link.click();
    link.remove();

    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// EVENT LISTENERS

eventSelect.addEventListener("change", loadRegistrations);

searchInput.addEventListener("input", renderRegistrations);

statusFilter.addEventListener("change", renderRegistrations);

refreshButton.addEventListener("click", () => {

    if (!busy && !loading) {
        loadEventsForRefresh();
    }

});

async function loadEventsForRefresh() {

    const currentId = eventSelect.value;

    loading = true;
    updateControls();

    try {

        events = await fetchAll(() =>
            supabaseClient
                .from("events")
                .select("id,title,event_type,price,capacity,status,event_date")
                .order("event_date", { ascending: false })
                .order("id")
        );

        eventSelect.replaceChildren(
            new Option("Select an event", "")
        );

        events.forEach(event => {
            eventSelect.appendChild(
                new Option(
                    event.title + " — " + event.status,
                    event.id
                )
            );
        });

        eventSelect.value = events.some(
            event => event.id === currentId
        ) ? currentId : "";

    } catch (error) {

        message.textContent = "Refresh failed: " + error.message;
        loading = false;
        updateControls();
        return;

    }

    loading = false;

    await loadRegistrations();
}

exportButton.addEventListener("click", exportRegistrations);

initialize();
