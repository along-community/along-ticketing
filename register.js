
// =================================
// ALONG EVENTS - GROUP REGISTRATION
// =================================

const eventId = new URLSearchParams(
    window.location.search
).get("id");

const $ = id => document.getElementById(id);

const form = $("registration-form");
const submitButton = $("submit-registration");
const loadingMessage = $("loading-message");
const message = $("registration-message");

const decreaseButton = $("decrease-attendees");
const increaseButton = $("increase-attendees");

const additionalAttendees = $("additional-attendees");
const attendeeTemplate = $("attendee-template");

let selectedEvent = null;
let submitting = false;
let registered = false;

let attendeeCount = 1;
let maxAttendees = 1;
let unitPrice = 0;


// =================================
// FORMAT DATE AND CURRENCY
// =================================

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

function formatCurrency(value) {

    return new Intl.NumberFormat("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 2
    }).format(value);

}


// =================================
// DISPLAY MESSAGES
// =================================

function showMessage(text, success = false) {

    message.textContent = text;

    message.style.color = success
        ? "#3bfafe"
        : "#ff6b6b";

}


// =================================
// UPDATE BOOKING SUMMARY
// =================================

function updateBookingSummary() {

    if (!selectedEvent) return;

    const totalAmount =
        Math.round(unitPrice * 100) *
        attendeeCount / 100;

    $("attendee-count").textContent =
        attendeeCount;

    $("summary-unit-price").textContent =
        selectedEvent.event_type === "free"
            ? "FREE"
            : formatCurrency(unitPrice);

    $("summary-attendee-count").textContent =
        attendeeCount;

    $("summary-total-amount").textContent =
        formatCurrency(totalAmount);

    decreaseButton.disabled =
        attendeeCount <= 1 ||
        submitting ||
        registered;

    increaseButton.disabled =
        attendeeCount >= maxAttendees ||
        submitting ||
        registered;

    $("group-limit-message").textContent =
        `Maximum ${maxAttendees} ${
            maxAttendees === 1
                ? "attendee"
                : "attendees"
        } per booking`;

    $("group-booking-message").textContent =
        attendeeCount >= maxAttendees
        && maxAttendees > 1

            ? "Maximum group size reached."

            : "";

    $("group-payment-note").hidden =
        selectedEvent.event_type !== "paid";

    $("additional-attendees-section").hidden =
        attendeeCount === 1;

    if (!registered && !submitting) {

        if (selectedEvent.event_type === "paid") {

            submitButton.textContent =
                "Proceed to Payment · " +
                formatCurrency(totalAmount) +
                " ↗";

        } else {

            submitButton.textContent =
                attendeeCount === 1

                    ? "Register Now ↗"

                    : `Register ${attendeeCount} Attendees ↗`;

        }

    }

}


// =================================
// CREATE ADDITIONAL ATTENDEE CARD
// =================================

function createAttendeeCard(number) {

    const clone =
        attendeeTemplate.content.cloneNode(true);

    const card =
        clone.querySelector(".additional-attendee-card");

    card.dataset.attendeeNumber = number;

    card.querySelector(".attendee-heading")
        .textContent = `Attendee ${number}`;

    const nameInput =
        card.querySelector(".additional-name");

    const ageInput =
        card.querySelector(".additional-age");

    const genderInput =
        card.querySelector(".additional-gender");

    nameInput.id = `attendee-${number}-name`;

    ageInput.id = `attendee-${number}-age`;

    genderInput.id = `attendee-${number}-gender`;

    card.querySelector(".attendee-name-label")
        .htmlFor = nameInput.id;

    card.querySelector(".attendee-age-label")
        .htmlFor = ageInput.id;

    card.querySelector(".attendee-gender-label")
        .htmlFor = genderInput.id;

    additionalAttendees.appendChild(clone);

}


// =================================
// UPDATE ADDITIONAL ATTENDEE CARDS
// =================================

function updateAttendeeCards() {

    const requiredCards = attendeeCount - 1;

    while (
        additionalAttendees.children.length <
        requiredCards
    ) {

        const number =
            additionalAttendees.children.length + 2;

        createAttendeeCard(number);

    }

    while (
        additionalAttendees.children.length >
        requiredCards
    ) {

        additionalAttendees.lastElementChild.remove();

    }

    updateBookingSummary();

}


// =================================
// QUANTITY BUTTONS
// =================================

increaseButton.addEventListener("click", () => {

    if (
        !selectedEvent ||
        submitting ||
        registered ||
        attendeeCount >= maxAttendees
    ) return;

    attendeeCount++;

    updateAttendeeCards();

});

decreaseButton.addEventListener("click", () => {

    if (
        !selectedEvent ||
        submitting ||
        registered ||
        attendeeCount <= 1
    ) return;

    const lastCard =
        additionalAttendees.lastElementChild;

    if (lastCard) {

        const hasDetails = Array.from(
            lastCard.querySelectorAll("input, select")
        ).some(field => field.value.trim() !== "");

        if (
            hasDetails &&
            !window.confirm(
                "Remove the last attendee and their details?"
            )
        ) return;

    }

    attendeeCount--;

    updateAttendeeCards();

});


// =================================
// VALIDATE ATTENDEE DETAILS
// =================================

function validateAttendee(name, age, gender, number) {

    const allowedGenders = [
        "male",
        "female",
        "other",
        "prefer_not_to_say"
    ];

    if (
        !name ||
        name.length < 2 ||
        name.length > 150
    ) {

        throw new Error(
            `Enter a valid name for attendee ${number}.`
        );

    }

    if (
        !Number.isInteger(age) ||
        age < 1 ||
        age > 120
    ) {

        throw new Error(
            `Enter a valid age for attendee ${number}.`
        );

    }

    if (!allowedGenders.includes(gender)) {

        throw new Error(
            `Select a valid gender for attendee ${number}.`
        );

    }

}


// =================================
// COLLECT ADDITIONAL ATTENDEES
// =================================

function collectAdditionalAttendees() {

    const attendees = [];

    const cards =
        additionalAttendees.querySelectorAll(
            ".additional-attendee-card"
        );

    cards.forEach((card, index) => {

        const number = index + 2;

        const fullName =
            card.querySelector(".additional-name")
                .value.trim();

        const age = Number(
            card.querySelector(".additional-age").value
        );

        const gender =
            card.querySelector(".additional-gender")
                .value;

        validateAttendee(
            fullName,
            age,
            gender,
            number
        );

        attendees.push({

            full_name: fullName,
            age: age,
            gender: gender

        });

    });

    return attendees;

}


// =================================
// LOAD SELECTED EVENT
// =================================

async function loadEvent() {

    if (!eventId) {

        loadingMessage.textContent =
            "No event selected.";

        return;

    }

    try {

        const { data, error } =
            await supabaseClient

                .from("events")

                .select(
                    "id,title,description,venue," +
                    "event_date,registration_deadline," +
                    "banner_url,event_type,price,status," +
                    "capacity,max_attendees_per_booking"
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

            throw new Error(
                "This event has already started."
            );

        }

        if (

            data.registration_deadline &&

            new Date(data.registration_deadline)
                <= new Date()

        ) {

            throw new Error(
                "Registration deadline has passed."
            );

        }

        selectedEvent = data;

        maxAttendees = Math.max(

            1,

            Math.min(

                100,

                Number(
                    data.max_attendees_per_booking
                ) || 1,

                Number(data.capacity) || 1

            )

        );

        unitPrice =
            data.event_type === "free"

                ? 0

                : Math.round(Number(data.price) * 100) / 100;

        if (
            data.event_type === "paid" &&
            (!Number.isFinite(unitPrice) || unitPrice <= 0)
        ) {

            throw new Error(
                "Ticket price is unavailable. Contact the Along team."
            );

        }

        $("event-title").textContent =
            data.title;

        $("event-description").textContent =
            data.description || "";

        $("event-venue").textContent =
            "Venue: " + data.venue;

        $("event-date").textContent =
            "Date: " + formatDate(data.event_date);

        $("event-deadline").textContent =

            data.registration_deadline

                ? "Register before: " +
                    formatDate(data.registration_deadline)

                : "";

        $("event-price").textContent =

            data.event_type === "free"

                ? "FREE EVENT"

                : formatCurrency(unitPrice) +
                    " / person";


        // VALIDATE EVENT POSTER

        if (data.banner_url) {

            try {

                const url = new URL(data.banner_url);

                if (

                    url.origin ===
                        new URL(SUPABASE_URL).origin

                    && url.pathname.startsWith(
                        "/storage/v1/object/public/event-posters/"
                    )

                ) {

                    const poster = $("event-poster");

                    poster.src = data.banner_url;

                    poster.hidden = false;

                }

            } catch {

                // Ignore invalid poster URLs.

            }

        }


        // INITIALIZE GROUP BOOKING

        $("group-booking-section").hidden =
            maxAttendees <= 1;

        $("booking-summary").hidden = false;

        attendeeCount = 1;

        updateAttendeeCards();

        loadingMessage.hidden = true;

        $("registration-content").hidden = false;

    } catch (error) {

        console.error("Event loading error:", error);

        loadingMessage.textContent =
            error.message ||
            "Unable to load event details.";

    }

}


// =================================
// SUBMIT GROUP REGISTRATION
// =================================

form.addEventListener("submit", async event => {

    event.preventDefault();

    if (
        submitting ||
        registered ||
        !selectedEvent
    ) return;

    if (!form.reportValidity()) return;

    submitting = true;

    submitButton.disabled = true;

    updateBookingSummary();

    submitButton.textContent =
        "Processing Registration...";

    showMessage(
        "Processing your registration...",
        true
    );

    try {

        const fullName =
            $("full-name").value.trim();

        const email =
            $("email").value.trim();

        const phone =
            $("phone").value.trim();

        const age =
            Number($("age").value);

        const gender =
            $("gender").value;

        const communityMember =
            $("community-member").value;

        const termsAccepted =
            $("terms").checked;


        // VALIDATE PRIMARY ATTENDEE

        validateAttendee(
            fullName,
            age,
            gender,
            1
        );

        if (!email || email.length > 254) {

            throw new Error(
                "Enter a valid email address."
            );

        }

        if (!/^[+]?[0-9]{10,15}$/.test(phone)) {

            throw new Error(
                "Enter a valid WhatsApp number."
            );

        }

        if (!["yes", "no"].includes(communityMember)) {

            throw new Error(
                "Select your community membership status."
            );

        }

        if (!termsAccepted) {

            throw new Error(
                "Please accept the registration conditions."
            );

        }

        if (
            attendeeCount < 1 ||
            attendeeCount > maxAttendees
        ) {

            throw new Error(
                "Invalid number of attendees."
            );

        }


        // COLLECT GROUP MEMBER DETAILS

        const groupMembers =
            collectAdditionalAttendees();

        if (
            groupMembers.length !== attendeeCount - 1
        ) {

            throw new Error(
                "Attendee details are incomplete."
            );

        }


        // LOCK FORM DURING SUBMISSION

        form.querySelectorAll("input, select")
            .forEach(element => {

                element.disabled = true;

            });


        // SEND REGISTRATION TO SUPABASE

        const { data, error } =
            await supabaseClient.rpc(

                "register_group_for_event",

                {

                    p_event_id:
                        selectedEvent.id,

                    p_full_name:
                        fullName,

                    p_email:
                        email,

                    p_phone:
                        phone,

                    p_age:
                        age,

                    p_gender:
                        gender,

                    p_is_community_member:
                        communityMember === "yes",

                    p_terms_accepted:
                        termsAccepted,

                    p_additional_attendees:
                        groupMembers

                }

            );

        if (error) throw error;

        if (!data || !data.success) {

            throw new Error(
                "Registration could not be completed."
            );

        }


        // REGISTRATION SUCCESSFUL

        registered = true;

        form.querySelectorAll(
            "input, select, button"
        ).forEach(element => {

            element.disabled = true;

        });

        submitButton.textContent =
            "Registration Submitted ✓";

        const confirmedCount =
            Number(data.attendee_count) ||
            attendeeCount;

        const serverTotal =
            Number(data.total_amount);

        if (Number.isFinite(serverTotal)) {

            $("summary-total-amount").textContent =
                formatCurrency(serverTotal);

        }


        // PAID EVENT

        if (data.event_type === "paid") {

            if (!data.payment_token) {

                showMessage(

                    "Registration received, but the payment " +
                    "session could not be created. " +
                    "Please contact the Along team.",

                    false

                );

                return;

            }

            try {

                sessionStorage.setItem(

                    "along_payment_token",

                    data.payment_token

                );

            } catch {

                showMessage(

                    "Registration received, but your browser " +
                    "could not save the payment session. " +
                    "Please contact the Along team. " +
                    "Do not register again.",

                    false

                );

                return;

            }

            showMessage(

                `Booking received for ${confirmedCount} ` +
                `attendee(s). Redirecting to payment...`,

                true

            );

            window.location.href = "payment.html";

            return;

        }


        // FREE EVENT - AUTOMATIC APPROVAL

       if (data.status === "confirmed") {

    showMessage(

        `Your registration for ${confirmedCount} ` +
        `${confirmedCount === 1 ? "attendee" : "attendees"} ` +
        "is confirmed! Check your registered email " +
        "address for your QR tickets. Delivery may " +
        "take a few minutes. Please check your Spam " +
        "folder if you do not receive the email, " +
        "or contact the Along team for assistance.",

        true

    );

}


        // FREE EVENT - MANUAL APPROVAL

        else {

            showMessage(

                `Registration received for ${confirmedCount} ` +
                `attendee(s)! ` +
                "Your booking is awaiting admin approval.",

                true

            );

        }

    } catch (error) {

        console.error("Registration error:", error);

        if (error.code === "P0001") {

            showMessage(error.message);

        } else if (
            error instanceof Error &&
            !error.code
        ) {

            showMessage(
                error.message ||
                "Unable to complete registration."
            );

        } else {

            showMessage(
                "Unable to verify registration. " +
                "Please contact the Along team before retrying."
            );

        }

    } finally {

        submitting = false;

        if (!registered) {

            form.querySelectorAll("input, select")
                .forEach(element => {

                    element.disabled = false;

                });

        }

        submitButton.disabled = registered;

        updateBookingSummary();

    }

});


// =================================
// INITIALIZE REGISTRATION PAGE
// =================================

loadEvent();
