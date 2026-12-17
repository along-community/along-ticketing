// ALONG - MANAGE EVENTS

const container = document.getElementById("manage-container");
const accessMessage = document.getElementById("access-message");
const eventsList = document.getElementById("events-list");
const searchInput = document.getElementById("search-events");
const statusFilter = document.getElementById("status-filter");
const message = document.getElementById("manage-message");
const refreshButton = document.getElementById("refresh-events");

let allEvents = [];
let updating = false;
let loading = false;

// VERIFY ADMIN ACCESS

async function initialize() {
    try {
        const { data, error } =
            await supabaseClient.auth.getUser();

        if (error || !data.user) {
            window.location.replace("admin-login.html");
            return;
        }

        const { data: role, error: roleError } =
            await supabaseClient.rpc("get_admin_role");

        if (roleError || !["super_admin", "admin"].includes(role)) {
            window.location.replace("admin-login.html");
            return;
        }

        accessMessage.hidden = true;
        container.hidden = false;

        await loadEvents();

    } catch (error) {
        accessMessage.textContent =
            "Unable to verify admin access.";
    }
}

// LOAD EVENTS

async function loadEvents() {
    if (loading) return;

    loading = true;
    refreshButton.disabled = true;
    message.textContent = "Loading events...";

    try {
        const records = [];
        const pageSize = 500;
        let offset = 0;

        while (true) {
            const { data, error } =
                await supabaseClient
                    .from("events")
                    .select("*")
                    .order("created_at", { ascending: false })
                    .order("id")
                    .range(offset, offset + pageSize - 1);

            if (error) throw error;

            records.push(...data);

            if (data.length < pageSize) break;

            offset += pageSize;
        }

        allEvents = records;
        renderEvents();

    } catch (error) {
        message.textContent =
            "Unable to load events: " + error.message;
    } finally {
        loading = false;
        refreshButton.disabled = false;
    }
}

// FORMAT DATE IN IST

function formatDate(value) {
    if (!value) return "Not specified";

    return new Date(value).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit"
    });
}

// CREATE HTML ELEMENT SAFELY

function createElement(tag, className, text) {
    const element = document.createElement(tag);

    if (className) element.className = className;

    if (text !== undefined) {
        element.textContent = text;
    }

    return element;
}

// CHANGE EVENT STATUS

async function updateStatus(event, newStatus) {
    if (updating || loading) return;

    if (newStatus === "open") {
        if (new Date(event.event_date) <= new Date()) {
            alert("Cannot open a past event.");
            return;
        }

        if (
            event.registration_deadline &&
            new Date(event.registration_deadline) <= new Date()
        ) {
            alert("The registration deadline has passed.");
            return;
        }
    }

    if (
        newStatus === "completed" &&
        new Date(event.event_date) > new Date()
    ) {
        alert("The event has not started yet.");
        return;
    }

    const confirmed = window.confirm(
        `Change "${event.title}" status to ${newStatus}?`
    );

    if (!confirmed) return;

    updating = true;

    document.querySelectorAll(".manage-actions button")
        .forEach(button => button.disabled = true);

    refreshButton.disabled = true;

    message.textContent = "Updating event...";

    try {
        const { data, error } =
            await supabaseClient
                .from("events")
                .update({ status: newStatus })
                .eq("id", event.id)
                .eq("status", event.status)
                .select("id")
                .maybeSingle();

        if (error) throw error;

        if (!data) {
            throw new Error(
                "Event changed or access denied. Refresh and try again."
            );
        }

        await loadEvents();

    } catch (error) {
        alert("Update failed: " + error.message);
    } finally {
        updating = false;
        refreshButton.disabled = false;
        renderEvents();
    }
}

// CREATE ACTION BUTTON

function addAction(container, label, event, status, danger = false) {
    const button = createElement(
        "button",
        danger ? "danger-button" : "",
        label
    );

    button.type = "button";
    button.disabled = updating;

    button.addEventListener("click", () => {
        updateStatus(event, status);
    });

    container.appendChild(button);
}

// RENDER EVENT CARDS

function renderEvents() {
    const search = searchInput.value.trim().toLowerCase();
    const filter = statusFilter.value;

    const filtered = allEvents.filter(event => {
        const matchesSearch =
            (event.title || "").toLowerCase().includes(search) ||
            (event.venue || "").toLowerCase().includes(search);

        const matchesStatus =
            filter === "all" || event.status === filter;

        return matchesSearch && matchesStatus;
    });

    eventsList.replaceChildren();

    message.textContent =
        `Showing ${filtered.length} of ${allEvents.length} events`;

    if (!filtered.length) {
        eventsList.appendChild(
            createElement("div", "empty-state", "No events found.")
        );
        return;
    }

    filtered.forEach(event => {
        const card = createElement("article", "manage-card");

        let validPoster = false;

        if (event.banner_url) {
            try {
                const url = new URL(event.banner_url);
                const project = new URL(SUPABASE_URL);

                validPoster =
                    url.origin === project.origin &&
                    url.pathname.startsWith(
                        "/storage/v1/object/public/event-posters/"
                    );
            } catch {
                validPoster = false;
            }
        }

        if (validPoster) {
            const image = createElement("img", "manage-poster");

            image.src = event.banner_url;
            image.alt = event.title;
            image.loading = "lazy";

            card.appendChild(image);
        } else {
            card.appendChild(
                createElement("div", "poster-placeholder", "✳")
            );
        }

        const body = createElement("div", "manage-card-body");

        body.appendChild(
            createElement(
                "span",
                "event-status status-" + event.status,
                event.status.toUpperCase()
            )
        );

        body.appendChild(
            createElement("h2", "", event.title)
        );

        body.appendChild(
            createElement(
                "p", "event-detail",
                "Venue: " + event.venue
            )
        );

        body.appendChild(
            createElement(
                "p", "event-detail",
                "Event: " + formatDate(event.event_date)
            )
        );

        body.appendChild(
            createElement(
                "p", "event-detail",
                "Deadline: " + formatDate(event.registration_deadline)
            )
        );

        body.appendChild(
            createElement(
                "p", "event-detail",
                "Capacity: " + event.capacity
            )
        );

        body.appendChild(
            createElement(
                "p", "event-price",
                event.event_type === "free"
                    ? "Free Event"
                    : Number(event.price).toLocaleString("en-IN", {
                        style: "currency",
                        currency: "INR"
                    })
            )
        );

        const approvalLabel = event.event_type === "paid"
            ? "Payment verification required" +
                (event.approval_mode === "automatic" ? " (legacy approval setting: automatic)" : "")
            : event.approval_mode === "automatic"
                ? "Automatic approval"
                : event.approval_mode === "manual"
                    ? "Manual approval"
                    : "Unknown approval setting";

        body.appendChild(
            createElement(
                "p", "event-detail",
                "Approval: " + approvalLabel
            )
        );

        const actions = createElement("div", "manage-actions");

        
if (["draft", "open", "closed"].includes(event.status)) {
    const edit = createElement("button", "", "Edit Event");

    edit.disabled = updating;

    edit.addEventListener("click", () => {
        window.location.href =
            "create-event.html?id=" +
            encodeURIComponent(event.id);
    });

    actions.appendChild(edit);
}


        if (event.status === "draft") {
            addAction(actions, "Publish", event, "open");
        }

        if (event.status === "open") {
            addAction(actions, "Close Registration", event, "closed");
        }

        if (event.status === "closed") {
            addAction(actions, "Reopen", event, "open");
        }

        if (
            ["open", "closed"].includes(event.status) &&
            new Date(event.event_date) <= new Date()
        ) {
            addAction(actions, "Mark Completed", event, "completed");
        }

        if (["draft", "open", "closed"].includes(event.status)) {
            addAction(actions, "Cancel Event", event, "cancelled", true);
        }

        const registrations = createElement(
    "button", "", "View Registrations"
);

registrations.disabled = updating;

registrations.addEventListener("click", () => {

    window.location.href =
        "manage-registrations.html?id=" +
        encodeURIComponent(event.id);

});

actions.appendChild(registrations);

        body.appendChild(actions);
        card.appendChild(body);
        eventsList.appendChild(card);
    });
}

// SEARCH, FILTER AND REFRESH

searchInput.addEventListener("input", renderEvents);
statusFilter.addEventListener("change", renderEvents);

refreshButton.addEventListener("click", () => {
    if (!updating) loadEvents();
});

initialize();
