// ALONG EVENTS - EVENT CREATION

const eventForm = document.getElementById("event-form");
const eventType = document.getElementById("event-type");
const priceGroup = document.getElementById("price-group");
const priceInput = document.getElementById("price");
const approvalMode = document.getElementById("approval-mode");
const approvalHelp = document.getElementById("approval-help");
const maxAttendeesInput = document.getElementById("max-attendees-per-booking");
const posterInput = document.getElementById("poster");
const posterPreview = document.getElementById("poster-preview");
const formMessage = document.getElementById("form-message");

let previewURL = null;
let isSaving = false;
const editEventId =
    new URLSearchParams(window.location.search).get("id");

let existingEvent = null;
let commercialLocked = false;

// VERIFY ADMIN ACCESS

async function verifyAdmin() {

    const accessMessage =
        document.getElementById("access-message");

    try {

        const { data, error } =
            await supabaseClient.auth.getUser();

        if (error || !data.user) {
            window.location.replace("admin-login.html");
            return;
        }

        const { data: role, error: roleError } =
            await supabaseClient.rpc("get_admin_role");

        if (roleError || ![
            "super_admin",
            "admin"
        ].includes(role)) {

            window.location.replace("admin-login.html");
            return;
        }

        if (editEventId) {
            await loadExistingEvent();
        }
        accessMessage.hidden = true;

        document.getElementById(
            "event-container"
        ).hidden = false;

    } catch (error) {

        accessMessage.textContent =
            "Unable to verify access. Please refresh.";

    }
}

// FREE OR PAID EVENT

function updatePriceField() {

    const paid = eventType.value === "paid";

    priceGroup.hidden = !paid;
    priceInput.required = paid;
    priceInput.disabled = !paid || commercialLocked;

    // Paid events require manual payment verification. Do not change legacy
    // stored settings on published events or events with registration history.
    if (paid && !commercialLocked) {
        approvalMode.value = "manual";
    }

    updateApprovalField();

    if (!paid) {
        priceInput.value = "";
    }
}

function updateApprovalField() {
    const paid = eventType.value === "paid";
    approvalMode.disabled = paid || commercialLocked;

    let help;
    if (paid) {
        help = "Paid bookings require manual payment verification before confirmation.";
        if (commercialLocked && approvalMode.value !== "manual") {
            help += " This event has a legacy stored approval setting; it is not changed here.";
        }
    } else {
        help = approvalMode.value === "automatic"
            ? "Eligible free bookings can be confirmed automatically without manual review."
            : "An Admin reviews and approves each free booking.";
    }
    if (commercialLocked) {
        help += " Approval mode is locked for published events or events with registrations.";
    }
    approvalHelp.textContent = help;
}

eventType.addEventListener("change", updatePriceField);
approvalMode.addEventListener("change", updateApprovalField);

updatePriceField();

// DISPLAY FORM MESSAGES

function showFormMessage(message, success = false) {

    formMessage.textContent = message;

    formMessage.style.color = success
        ? "#3bfafe"
        : "#ff6b6b";
}

// VALIDATE POSTER

function validatePoster(file) {

    const allowedTypes = [
        "image/jpeg",
        "image/png",
        "image/webp"
    ];

    if (!allowedTypes.includes(file.type)) {
        throw new Error(
            "Please select a JPG, PNG or WebP image."
        );
    }

    if (file.size > 10 * 1024 * 1024) {
        throw new Error(
            "Poster must be smaller than 10 MB."
        );
    }
}

// POSTER PREVIEW

posterInput.addEventListener("change", () => {

    const file = posterInput.files[0];

    if (previewURL) {
        URL.revokeObjectURL(previewURL);
        previewURL = null;
    }

    posterPreview.hidden = true;
    posterPreview.removeAttribute("src");

    if (!file) return;

    try {

        validatePoster(file);

        previewURL = URL.createObjectURL(file);

        posterPreview.src = previewURL;
        posterPreview.hidden = false;

        formMessage.textContent = "";

    } catch (error) {

        showFormMessage(error.message);
        posterInput.value = "";

    }
});

// UPLOAD POSTER TO SUPABASE STORAGE

async function uploadPoster(file) {

    validatePoster(file);

    const extensions = {
        "image/jpeg": "jpg",
        "image/png": "png",
        "image/webp": "webp"
    };

    const extension = extensions[file.type];

    const fileName =
        crypto.randomUUID() + "." + extension;

    const filePath = "posters/" + fileName;

    const { error } =
        await supabaseClient.storage
            .from("event-posters")
            .upload(filePath, file, {
                cacheControl: "3600",
                contentType: file.type,
                upsert: false
            });

    if (error) throw error;

    const { data } =
        supabaseClient.storage
            .from("event-posters")
            .getPublicUrl(filePath);

    return {
        path: filePath,
        url: data.publicUrl
    };
}

// CONVERT INDIAN TIME TO UTC

function convertIST(value) {

    const date = new Date(value + ":00+05:30");

    if (Number.isNaN(date.getTime())) {
        throw new Error("Please enter a valid date.");
    }

    return date.toISOString();
}

// SAVE OR PUBLISH EVENT

eventForm.addEventListener("submit", async (event) => {

    event.preventDefault();

    if (isSaving) return;

    if (editEventId && !existingEvent) {
        showFormMessage("Existing event could not be loaded. Refresh and try again.");
        return;
    }

    const status = existingEvent
    ? existingEvent.status
    : event.submitter?.value === "open"
        ? "open"
        : "draft";

    const buttons =
        eventForm.querySelectorAll("button[type='submit']");

    let uploadedPoster = null;
    let insertAttempted = false;

    isSaving = true;

    buttons.forEach(button => {
        button.disabled = true;
    });

    try {

        const title =
            document.getElementById("title").value.trim();

        const description =
            document.getElementById("description").value.trim();

        const venue =
            document.getElementById("venue").value.trim();

        const eventDate = convertIST(
            document.getElementById("event-date").value
        );

        const deadline = convertIST(
            document.getElementById("deadline").value
        );

        const capacity = Number(
            document.getElementById("capacity").value
        );

        const maxAttendees = Number(maxAttendeesInput.value);

        const type = eventType.value;
        const selectedApproval = commercialLocked
            ? existingEvent.approval_mode
            : type === "paid" ? "manual" : approvalMode.value;

        if (!["free", "paid"].includes(type)) {
            throw new Error("Choose a valid event type.");
        }
        if (!["manual", "automatic"].includes(selectedApproval)) {
            throw new Error("Choose a valid approval mode.");
        }

        const price = type === "paid"
            ? Number(priceInput.value)
            : 0;

        if (!title || !description || !venue) {
            throw new Error("Please fill all event details.");
        }

        if (new Date(eventDate) <= new Date()) {
            throw new Error(
                "Event date must be in the future."
            );
        }

        if (new Date(deadline) > new Date(eventDate)) {
            throw new Error(
                "Registration deadline cannot be after the event."
            );
        }

        if (
            status === "open" &&
            new Date(deadline) <= new Date()
        ) {
            throw new Error(
                "Registration deadline must be in the future."
            );
        }

        if (!Number.isInteger(maxAttendees) || maxAttendees < 1 || maxAttendees > 100 || maxAttendees > capacity) {
            throw new Error("Maximum attendees per booking must be between 1 and 100 and cannot exceed event capacity.");
        }

        if (!Number.isInteger(capacity) || capacity < 1) {
            throw new Error("Enter a valid event capacity.");
        }

        if (
            type === "paid" &&
            (!Number.isFinite(price) || price <= 0)
        ) {
            throw new Error("Enter a valid ticket price.");
        }

        showFormMessage("Saving your event...", true);

        const file = posterInput.files[0];

        if (file) {

            showFormMessage("Uploading event poster...", true);

            uploadedPoster = await uploadPoster(file);

        }

        const eventData = {

            title: title,
            description: description,
            venue: venue,
            event_date: eventDate,
            registration_deadline: deadline,
            event_type: type,
            approval_mode: selectedApproval,
            price: price,
            capacity: capacity,
            max_attendees_per_booking: maxAttendees,
            banner_url: uploadedPoster?.url ||
    existingEvent?.banner_url || null,
            status: status

        };

        
insertAttempted = true;

if (editEventId && !existingEvent) {
    throw new Error("Existing event could not be loaded.");
}

if (existingEvent) {

    if (commercialLocked) {
        delete eventData.event_type;
        delete eventData.approval_mode;
        delete eventData.price;
        delete eventData.capacity;
        delete eventData.max_attendees_per_booking;
    }

    delete eventData.status;

    const { data, error } =
        await supabaseClient
            .from("events")
            .update(eventData)
            .eq("id", existingEvent.id)
            .eq("status", existingEvent.status)
            .eq("approval_mode", existingEvent.approval_mode)
            .select("id")
            .maybeSingle();

    if (error) throw error;

    if (!data) {
        throw new Error(
            "Event changed or access denied. Reload and try again."
        );
    }

} else {

    const { error } =
        await supabaseClient
            .from("events")
            .insert(eventData);

    if (error) throw error;
}


      showFormMessage(
    existingEvent
        ? "Event updated successfully!"
        : status === "open"
            ? "Event published successfully!"
            : "Event saved as draft!",
    true
);

        eventForm.reset();

        updatePriceField();

        if (previewURL) {
            URL.revokeObjectURL(previewURL);
            previewURL = null;
        }

        posterPreview.hidden = true;
        posterPreview.removeAttribute("src");

        setTimeout(() => {
            window.location.replace("manage-events.html");
        }, 1500);

    } catch (error) {

        console.error("Event creation error:", error);

        if (uploadedPoster && !insertAttempted) {

            await supabaseClient.storage
                .from("event-posters")
                .remove([uploadedPoster.path]);

        }

        showFormMessage(
            error.message || "Unable to create event."
        );

        isSaving = false;

        buttons.forEach(button => {
            button.disabled = false;
        });

    }

});


// LOAD EXISTING EVENT FOR EDITING

function toISTInput(value) {

    if (!value) return "";

    return new Date(
        new Date(value).getTime() + 330 * 60000
    ).toISOString().slice(0, 16);
}

async function loadExistingEvent() {

    const { data, error } =
        await supabaseClient
            .from("events")
            .select("*")
            .eq("id", editEventId)
            .single();

    if (error) throw error;

    if (!["draft", "open", "closed"].includes(data.status)) {
        throw new Error("This event cannot be edited.");
    }

    if (!["manual", "automatic"].includes(data.approval_mode)) {
        throw new Error("Existing event has an invalid approval mode.");
    }

    existingEvent = data;

    document.getElementById("page-heading")
        .textContent = "Edit Event.";

    document.getElementById("title").value =
        data.title;

    document.getElementById("description").value =
        data.description || "";

    document.getElementById("venue").value =
        data.venue;

    document.getElementById("event-date").value =
        toISTInput(data.event_date);

    document.getElementById("deadline").value =
        toISTInput(data.registration_deadline);

    eventType.value = data.event_type;
    approvalMode.value = data.approval_mode;
    priceInput.value = data.price;

    document.getElementById("capacity").value =
        data.capacity;

    maxAttendeesInput.value = data.max_attendees_per_booking ?? 1;

    if (data.banner_url) {
        posterPreview.src = data.banner_url;
        posterPreview.hidden = false;
    }

    const { count, error: registrationError } =
        await supabaseClient
            .from("registrations")
            .select("*", { count: "exact", head: true })
            .eq("event_id", editEventId);

    if (registrationError) throw registrationError;

    if (count > 0 || data.status !== "draft") {

        commercialLocked = true;

        eventType.disabled = true;
        priceInput.disabled = true;

        document.getElementById("capacity").disabled = true;
        maxAttendeesInput.disabled = true;
        approvalMode.disabled = true;

        showFormMessage(
            "Ticket and approval settings are locked for published events or events with registrations.",
            true
        );
    }

    updatePriceField();

    document.getElementById("draft-button").hidden = true;

    document.getElementById("publish-button")
        .textContent = "Save Changes ↗";
}

verifyAdmin();
