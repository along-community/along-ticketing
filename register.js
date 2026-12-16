
// ALONG - ATTENDEE REGISTRATION

const eventId = new URLSearchParams(
    window.location.search
).get("id");

const form = document.getElementById("registration-form");
const submitButton = document.getElementById("submit-registration");
const loadingMessage = document.getElementById("loading-message");
const message = document.getElementById("registration-message");

let selectedEvent = null;
let submitting = false;
let registered = false;

// FORMAT EVENT DATE

function formatDate(value) {
    return new Date(value).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit"
    });
}

// DISPLAY MESSAGES

function showMessage(text, success = false) {
    message.textContent = text;
    message.style.color = success
        ? "#3bfafe"
        : "#ff6b6b";
}

// LOAD SELECTED EVENT

async function loadEvent() {

    if (!eventId) {
        loadingMessage.textContent = "No event selected.";
        return;
    }

    try {

        const { data, error } =
            await supabaseClient
                .from("events")
                .select(
                    "id,title,description,venue,event_date," +
                    "registration_deadline,banner_url," +
                    "event_type,price,status"
                )
                .eq("id", eventId)
                .eq("status", "open")
                .single();

        if (error || !data) {
            throw new Error(
                "This event is unavailable or registrations are closed."
            );
        }

        if (new Date(data.event_date) <= new Date()) {
            throw new Error("This event has already started.");
        }

        if (
            data.registration_deadline &&
            new Date(data.registration_deadline) <= new Date()
        ) {
            throw new Error("Registration deadline has passed.");
        }

        selectedEvent = data;

        document.getElementById("event-title")
            .textContent = data.title;

        document.getElementById("event-description")
            .textContent = data.description;

        document.getElementById("event-venue")
            .textContent = "Venue: " + data.venue;

        document.getElementById("event-date")
            .textContent = "Date: " + formatDate(data.event_date);

        document.getElementById("event-deadline")
            .textContent = data.registration_deadline
                ? "Register before: " +
                    formatDate(data.registration_deadline)
                : "";

        document.getElementById("event-price")
            .textContent = data.event_type === "free"
                ? "FREE EVENT"
                : "₹" + Number(data.price).toLocaleString("en-IN");

        if (data.banner_url) {
            try {
                const url = new URL(data.banner_url);

                if (
                    url.origin === new URL(SUPABASE_URL).origin &&
                    url.pathname.startsWith(
                        "/storage/v1/object/public/event-posters/"
                    )
                ) {
                    const poster =
                        document.getElementById("event-poster");

                    poster.src = data.banner_url;
                    poster.hidden = false;
                }
            } catch {
                // Ignore invalid poster URLs.
            }
        }

        submitButton.textContent =
            data.event_type === "paid"
                ? "Submit Registration ↗"
                : "Register Now ↗";

        loadingMessage.hidden = true;

        document.getElementById("registration-content")
            .hidden = false;

    } catch (error) {

        loadingMessage.textContent = error.message;

    }
}

// SUBMIT REGISTRATION

form.addEventListener("submit", async (event) => {

    event.preventDefault();

    if (submitting || registered || !selectedEvent) return;

    submitting = true;
    submitButton.disabled = true;

    showMessage("Processing your registration...", true);

    try {

        const ageValue =
            document.getElementById("age").value;

        const genderValue =
            document.getElementById("gender").value;

        const { data, error } =
            await supabaseClient.rpc("register_for_event", {

                p_event_id: selectedEvent.id,

                p_full_name:
                    document.getElementById("full-name")
                        .value.trim(),

                p_email:
                    document.getElementById("email")
                        .value.trim(),

                p_phone:
                    document.getElementById("phone")
                        .value.trim(),

                p_age: Number(ageValue),

p_gender: genderValue,

                p_is_community_member:
                    document.getElementById("community-member")
                        .value === "yes",

                p_terms_accepted:
                    document.getElementById("terms").checked

            });

        if (error) throw error;

        if (!data || !data.success) {
            throw new Error("Registration could not be completed.");
        }

        registered = true;

        form.querySelectorAll("input, select, button")
            .forEach(element => element.disabled = true);

        submitButton.textContent = "Registration Submitted";

        if (data.event_type === "paid") {

          if (!data.payment_token) {
    showMessage(
        "Payment session could not be created. " +
        "Please contact the Along team.",
        false
    );
    return;
}

sessionStorage.setItem(
    "along_payment_token",
    data.payment_token
);

window.location.href = "payment.html";

return;

        } else if (data.status === "confirmed") {

            showMessage(
                "Your registration is confirmed! " +
                "Ticket delivery is not yet available.",
                true
            );

        } else {

            showMessage(
                "Registration received! " +
                "Your registration is awaiting admin approval.",
                true
            );

        }

    } catch (error) {

        console.error("Registration error:", error);

        showMessage(
            error.code === "P0001"
                ? error.message
                : "Unable to register. Please contact the Along team."
        );

    } finally {

        submitting = false;
        submitButton.disabled = registered;

    }

});

loadEvent();
