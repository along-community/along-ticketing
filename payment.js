
/* =========================================
   ALONG EVENTS - GROUP PAYMENT SYSTEM
========================================= */

const $ = id => document.getElementById(id);

const MAX_FILE_SIZE = 5 * 1024 * 1024;

const ALLOWED_TYPES = [
    "image/jpeg",
    "image/png",
    "image/webp"
];

const SESSION_KEY = "along_payment_token";

const UPLOAD_URL =
    SUPABASE_URL.replace(/\/$/, "") +
    "/functions/v1/upload-payment-proof";

let paymentDetails = null;
let paymentToken = null;
let countdownInterval = null;
let previewURL = null;

let expiresAt = 0;
let serverOffset = 0;

let attendeeCount = 1;
let unitPrice = 0;
let totalAmount = 0;

let isSubmitting = false;
let paymentCompleted = false;


/* =========================================
   FORMAT CURRENCY
========================================= */

function formatCurrency(value) {

    return new Intl.NumberFormat("en-IN", {

        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 2

    }).format(value);

}

function formatAttendeeCount(count) {

    return count === 1
        ? "1 Person"
        : `${count} People`;

}


/* =========================================
   SESSION MANAGEMENT
========================================= */

function clearPaymentSession() {

    try {

        sessionStorage.removeItem(SESSION_KEY);

    } catch {

        // Browser storage may be unavailable.

    }

}

function releasePreview() {

    if (previewURL) {

        URL.revokeObjectURL(previewURL);

        previewURL = null;

    }

    $("screenshot-preview").hidden = true;

    $("screenshot-preview").removeAttribute("src");

}


/* =========================================
   PAGE STATES
========================================= */

function showState(state) {

    [
        "payment-loading",
        "payment-error",
        "payment-content",
        "payment-success",
        "payment-expired"

    ].forEach(id => {

        $(id).hidden = id !== state;

    });

}

function showError(message) {

    clearInterval(countdownInterval);

    $("payment-error-message").textContent =
        message;

    showState("payment-error");

}

function showExpired() {

    if (paymentCompleted) return;

    clearInterval(countdownInterval);

    clearPaymentSession();

    releasePreview();

    $("expired-booking-description").textContent =

        attendeeCount > 1

            ? `The unpaid reservation for all ${
                attendeeCount
            } attendees has expired.`

            : "The unpaid booking is no longer reserved.";

    showState("payment-expired");

}

function showSuccess() {

    paymentCompleted = true;

    clearInterval(countdownInterval);

    clearPaymentSession();

    releasePreview();

    $("success-attendee-count").textContent =
        formatAttendeeCount(attendeeCount);

    $("success-payment-amount").textContent =
        formatCurrency(totalAmount);

    $("success-booking-details").hidden = false;

    $("payment-success-description").textContent =

        attendeeCount > 1

            ? `Your booking for ${attendeeCount} attendees ` +
              "is awaiting payment verification by the Along team."

            : "Your registration is awaiting payment " +
              "verification by the Along team.";

    showState("payment-success");

}


/* =========================================
   VALIDATE BOOKING INFORMATION
========================================= */

function validateBookingDetails(data) {

    attendeeCount = Number(data.attendee_count);

    unitPrice = Number(data.unit_price);

    totalAmount = Number(data.total_amount);

    const returnedAmount = Number(data.amount);

    if (

        !Number.isInteger(attendeeCount) ||

        attendeeCount < 1 ||

        attendeeCount > 100

    ) {

        throw new Error("Invalid attendee count.");

    }

    if (

        !Number.isFinite(unitPrice) ||

        unitPrice <= 0

    ) {

        throw new Error("Invalid price per person.");

    }

    if (

        !Number.isFinite(totalAmount) ||

        totalAmount <= 0

    ) {

        throw new Error("Invalid total payment amount.");

    }

    const unitPaise = Math.round(unitPrice * 100);

    const totalPaise = Math.round(totalAmount * 100);

    if (

        !Number.isSafeInteger(unitPaise) ||

        !Number.isSafeInteger(totalPaise) ||

        unitPaise * attendeeCount !== totalPaise ||

        !Number.isFinite(returnedAmount) ||

        Math.round(returnedAmount * 100) !== totalPaise

    ) {

        throw new Error(
            "Booking amount mismatch. " +
            "Please contact the Along team."
        );

    }

}


/* =========================================
   INITIALIZE PAYMENT PAGE
========================================= */

async function initializePayment() {

    try {

        paymentToken =
            sessionStorage.getItem(SESSION_KEY);

        if (!paymentToken) {

            showError(
                "No active payment session found. " +
                "Please register for an event first."
            );

            return;

        }

        const uuidPattern =
            /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

        if (!uuidPattern.test(paymentToken)) {

            showError("Invalid payment session.");

            return;

        }

        const { data, error } =
            await supabaseClient.rpc(

                "get_payment_details",

                {
                    p_token: paymentToken
                }

            );

        if (error || !data?.success) {

            showError(

                "Your payment session is unavailable, " +
                "expired or already submitted. " +
                "If you have paid, contact the Along team."

            );

            return;

        }

        validateBookingDetails(data);

        paymentDetails = data;

        expiresAt =
            new Date(data.expires_at).getTime();

        serverOffset =
            new Date(data.server_time).getTime()
            - Date.now();

        if (

            !Number.isFinite(expiresAt) ||

            !Number.isFinite(serverOffset)

        ) {

            showError("Invalid payment deadline.");

            return;

        }

        if (expiresAt <= Date.now() + serverOffset) {

            showExpired();

            return;

        }

        populatePaymentDetails();

        showState("payment-content");

        startCountdown();

    } catch (error) {

        showError(

            "Unable to load or validate your booking. " +
            "Please contact the Along team if the issue continues."

        );

    }

}


/* =========================================
   POPULATE GROUP BOOKING DETAILS
========================================= */

function populatePaymentDetails() {

    const isGroup = attendeeCount > 1;

    $("payment-event-name").textContent =
        paymentDetails.event_title;

    $("payment-attendee-name").textContent =
        paymentDetails.attendee_name;


    // BOOKING TYPE

    $("payment-booking-type").textContent =

        isGroup

            ? "Group Booking"

            : "Individual Booking";

    $("payment-booking-type").hidden = false;


    // ATTENDEE COUNT

    $("payment-attendee-count").textContent =
        formatAttendeeCount(attendeeCount);


    // PRICE PER PERSON

    $("payment-unit-price").textContent =
        formatCurrency(unitPrice);


    // BOOKING CALCULATION

    $("payment-calculation").textContent =

        `${attendeeCount} × ${formatCurrency(unitPrice)}`;

    $("payment-price-breakdown").hidden = false;


    // TOTAL AMOUNT

    $("payment-amount").textContent =
        formatCurrency(totalAmount);

    $("qr-payment-amount").textContent =
        formatCurrency(totalAmount);

    $("payment-total-description").textContent =

        isGroup

            ? `For all ${attendeeCount} attendees`

            : "For one attendee";


    // GROUP PAYMENT NOTICE

    $("group-payment-notice").hidden = !isGroup;

    $("group-payment-description").textContent =

        `Make one combined payment of ` +
        `${formatCurrency(totalAmount)} for your ` +
        `entire group of ${attendeeCount} people.`;

    $("upi-group-payment-note").hidden = !isGroup;

    $("group-upload-notice").hidden = !isGroup;


    // INTRODUCTION

    $("payment-intro-description").textContent =

        isGroup

            ? `Complete your payment to continue your ` +
              `booking for ${attendeeCount} attendees.`

            : "Complete your payment to continue your booking.";


    // SCREENSHOT UPLOAD INSTRUCTIONS

    $("payment-upload-description").textContent =

        isGroup

            ? `Upload one screenshot showing your successful ` +
              `payment of ${formatCurrency(totalAmount)} ` +
              `for the entire group.`

            : "Upload a screenshot of your successful UPI payment.";


    // PAYMENT CONFIRMATION

    $("payment-confirmation-text").textContent =

        `I confirm that I have successfully paid ` +
        `the complete booking amount of ` +
        `${formatCurrency(totalAmount)}.`;


    // TICKET INFORMATION

    $("payment-ticket-note").textContent =

        isGroup

            ? `Tickets for all ${attendeeCount} attendees ` +
              "will be issued after payment verification " +
              "once ticket delivery is available."

            : "Your ticket will be issued after payment " +
              "verification once ticket delivery is available.";


    // PAYMENT AVAILABILITY

    if (

        paymentDetails.payment_enabled === true &&

        typeof paymentDetails.upi_id === "string" &&

        paymentDetails.upi_id.trim() &&

        paymentDetails.payee_name

    ) {

        $("payment-disabled-notice").hidden = true;

        $("upi-payment-section").hidden = false;

        $("payment-proof-form").hidden = false;

        generateUPIPayment();

    } else {

        $("payment-disabled-notice").hidden = false;

        $("upi-payment-section").hidden = true;

        $("payment-proof-form").hidden = true;

        $("payment-intro-description").textContent =

            "Your booking details are shown below. " +
            "Payments are currently unavailable.";

        $("timer-message").textContent =

            "This reservation expires after 30 minutes. " +
            "Do not transfer money while payments are disabled.";

    }

}


/* =========================================
   GENERATE COMBINED UPI PAYMENT
========================================= */

function generateUPIPayment() {

    const upiId = paymentDetails.upi_id.trim();

    const payeeName = paymentDetails.payee_name;

    const amount = totalAmount.toFixed(2);

    $("payment-payee").textContent = payeeName;

    $("payment-upi-id").textContent = upiId;

    $("qr-payment-amount").textContent =
        formatCurrency(totalAmount);

    const transactionNote =

        attendeeCount > 1

            ? `Along Events - ${attendeeCount} attendees`

            : "Along Events - Individual booking";

    const upiURI =

        "upi://pay" +

        "?pa=" + encodeURIComponent(upiId) +

        "&pn=" + encodeURIComponent(payeeName) +

        "&am=" + encodeURIComponent(amount) +

        "&cu=INR" +

        "&tn=" + encodeURIComponent(transactionNote);

    $("payment-qr").replaceChildren();

    if (typeof QRCode !== "undefined") {

        try {

            new QRCode($("payment-qr"), {

                text: upiURI,

                width: 190,

                height: 190,

                colorDark: "#000000",

                colorLight: "#ffffff",

                correctLevel: QRCode.CorrectLevel.M

            });

        } catch {

            $("payment-qr").textContent =

                "QR unavailable. Use the UPI ID below.";

        }

    } else {

        $("payment-qr").textContent =

            "QR unavailable. Use the UPI ID below.";

    }

    const upiButton = $("open-upi-button");

    upiButton.href = upiURI;

    upiButton.hidden = false;

}


/* =========================================
   COPY UPI ID
========================================= */

$("copy-upi-button").addEventListener(

    "click",

    async () => {

        if (

            paymentDetails?.payment_enabled !== true ||

            paymentCompleted ||

            expiresAt <= Date.now() + serverOffset

        ) return;

        try {

            await navigator.clipboard.writeText(

                paymentDetails.upi_id

            );

            $("copy-upi-button").textContent =
                "Copied!";

            setTimeout(() => {

                $("copy-upi-button").textContent =
                    "Copy UPI ID";

            }, 2000);

        } catch {

            $("copy-upi-button").textContent =
                "Copy the UPI ID manually";

        }

    }

);

$("open-upi-button").addEventListener(

    "click",

    event => {

        if (

            paymentDetails?.payment_enabled !== true ||

            paymentCompleted ||

            isSubmitting ||

            expiresAt <= Date.now() + serverOffset

        ) {

            event.preventDefault();

        }

    }

);


/* =========================================
   30-MINUTE GROUP COUNTDOWN
========================================= */

function startCountdown() {

    clearInterval(countdownInterval);

    countdownInterval =
        setInterval(updateCountdown, 1000);

    updateCountdown();

}

function updateCountdown() {

    if (paymentCompleted) return;

    const remaining =

        expiresAt - (Date.now() + serverOffset);

    if (remaining <= 0) {

        $("payment-countdown").textContent =
            "00:00";

        $("timer-progress").style.width = "0%";

        $("submit-payment-button").disabled = true;

        $("copy-upi-button").disabled = true;

        $("open-upi-button").removeAttribute("href");

        $("upi-payment-section").hidden = true;

        if (isSubmitting) {

            $("timer-message").textContent =

                "Waiting for submission result...";

            return;

        }

        showExpired();

        return;

    }

    const totalSeconds =
        Math.ceil(remaining / 1000);

    const minutes =
        Math.floor(totalSeconds / 60);

    const seconds =
        totalSeconds % 60;

    $("payment-countdown").textContent =

        String(minutes).padStart(2, "0") +

        ":" +

        String(seconds).padStart(2, "0");

    const progress = Math.max(

        0,

        Math.min(

            100,

            remaining / (30 * 60 * 1000) * 100

        )

    );

    $("timer-progress").style.width =
        progress + "%";

    if (remaining <= 5 * 60 * 1000) {

        document.querySelector(".timer-card")
            .classList.add("urgent");

    }

}


/* =========================================
   SCREENSHOT VALIDATION
========================================= */

function validateScreenshot(file) {

    if (!file) {

        return "Please select a payment screenshot.";

    }

    if (!ALLOWED_TYPES.includes(file.type)) {

        return "Only JPG, PNG and WebP are allowed.";

    }

    if (

        file.size === 0 ||

        file.size > MAX_FILE_SIZE

    ) {

        return "Screenshot must be between 1 byte and 5 MB.";

    }

    return null;

}


/* =========================================
   SCREENSHOT PREVIEW
========================================= */

$("payment-screenshot").addEventListener(

    "change",

    () => {

        if (isSubmitting || paymentCompleted) return;

        const file =
            $("payment-screenshot").files[0];

        const preview =
            $("screenshot-preview");

        releasePreview();

        $("selected-file-name").textContent = "";

        $("payment-form-message").textContent = "";

        if (!file) return;

        const error = validateScreenshot(file);

        if (error) {

            $("payment-form-message").textContent =
                error;

            $("payment-form-message").style.color =
                "#ff6464";

            $("payment-screenshot").value = "";

            return;

        }

        $("selected-file-name").textContent =
            file.name;

        previewURL = URL.createObjectURL(file);

        preview.src = previewURL;

        preview.hidden = false;

    }

);


/* =========================================
   SUBMIT GROUP PAYMENT SCREENSHOT
========================================= */

$("payment-proof-form").addEventListener(

    "submit",

    async event => {

        event.preventDefault();

        if (isSubmitting || paymentCompleted) return;

        const message =
            $("payment-form-message");

        const button =
            $("submit-payment-button");

        message.textContent = "";

        message.style.color = "#ff6464";

        if (paymentDetails?.payment_enabled !== true) {

            message.textContent =

                "Payments are currently disabled.";

            return;

        }

        if (

            expiresAt <= Date.now() + serverOffset

        ) {

            showExpired();

            return;

        }

        const file =
            $("payment-screenshot").files[0];

        const validationError =
            validateScreenshot(file);

        if (validationError) {

            message.textContent = validationError;

            return;

        }

        if (!$("payment-confirm-checkbox").checked) {

            message.textContent =

                "Please confirm your payment.";

            return;

        }

        isSubmitting = true;

        button.disabled = true;

        $("payment-screenshot").disabled = true;

        $("payment-confirm-checkbox").disabled = true;

        $("copy-upi-button").disabled = true;

        $("upi-payment-section").hidden = true;

        button.textContent =
            "Uploading Screenshot...";

        message.textContent =

            "Submitting payment proof for your booking. " +
            "Please do not close this page.";

        message.style.color = "#3bfafe";

        try {

            const formData = new FormData();

            formData.append(

                "payment_token",

                paymentToken

            );

            formData.append(

                "screenshot",

                file

            );

            const response = await fetch(

                UPLOAD_URL,

                {

                    method: "POST",

                    body: formData,

                    cache: "no-store",

                    credentials: "omit",

                    referrerPolicy: "no-referrer"

                }

            );

            const result =

                await response.json();

            if (!response.ok || !result.success) {

                throw new Error(

                    "Payment proof could not be confirmed."

                );

            }

            showSuccess();

        } catch (error) {

            clearInterval(countdownInterval);

            message.textContent =

                "We could not confirm whether your screenshot " +
                "was received. Contact the Along team to verify " +
                "your booking. Do not pay again.";

            message.style.color = "#ff6464";

            // Avoid repeat payment or submission when
            // the server result is uncertain.

            button.textContent =
                "Verification Required";

            $("timer-message").textContent =

                "Payment submission status requires verification.";

        } finally {

            isSubmitting = false;

            button.disabled = true;

        }

    }

);


/* =========================================
   CLEANUP
========================================= */

window.addEventListener("pagehide", () => {

    if (previewURL) {

        URL.revokeObjectURL(previewURL);

        previewURL = null;

    }

});

window.addEventListener("pageshow", event => {

    if (event.persisted) {

        window.location.reload();

    }

});


/* =========================================
   START PAYMENT PAGE
========================================= */

initializePayment();
