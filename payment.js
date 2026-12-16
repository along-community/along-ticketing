
/* =========================================
   ALONG EVENTS - PAYMENT SYSTEM
========================================= */

const $ = (id) => document.getElementById(id);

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
let isSubmitting = false;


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

    clearInterval(countdownInterval);

    sessionStorage.removeItem(SESSION_KEY);

    showState("payment-expired");

}

function showSuccess() {

    clearInterval(countdownInterval);

    sessionStorage.removeItem(SESSION_KEY);

    showState("payment-success");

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

    } catch {

        showError(
            "Unable to load your booking. " +
            "Please try again."
        );

    }

}


/* =========================================
   BOOKING DETAILS
========================================= */

function populatePaymentDetails() {

    $("payment-event-name").textContent =
        paymentDetails.event_title;

    $("payment-attendee-name").textContent =
        paymentDetails.attendee_name;

    const amount = Number(paymentDetails.amount);

    if (!Number.isFinite(amount) || amount <= 0) {
        throw new Error("Invalid payment amount.");
    }

    $("payment-amount").textContent =
        new Intl.NumberFormat("en-IN", {
            style: "currency",
            currency: "INR"
        }).format(amount);

    if (
        paymentDetails.payment_enabled === true &&
        paymentDetails.upi_id
    ) {

        $("payment-disabled-notice").hidden = true;

        $("upi-payment-section").hidden = false;

        $("payment-proof-form").hidden = false;

        generateUPIPayment();

    } else {

        $("payment-disabled-notice").hidden = false;

        $("upi-payment-section").hidden = true;

        $("payment-proof-form").hidden = true;

    }

}


/* =========================================
   GENERATE UPI PAYMENT
========================================= */

function generateUPIPayment() {

    const upiId = paymentDetails.upi_id;

    const payeeName = paymentDetails.payee_name;

    const amount =
        Number(paymentDetails.amount).toFixed(2);

    $("payment-payee").textContent = payeeName;

    $("payment-upi-id").textContent = upiId;

    const upiURI =
        "upi://pay" +
        "?pa=" + encodeURIComponent(upiId) +
        "&pn=" + encodeURIComponent(payeeName) +
        "&am=" + encodeURIComponent(amount) +
        "&cu=INR" +
        "&tn=" + encodeURIComponent("Along Events");

    $("payment-qr").innerHTML = "";

    if (typeof QRCode !== "undefined") {

        new QRCode($("payment-qr"), {

            text: upiURI,

            width: 190,

            height: 190,

            colorDark: "#000000",

            colorLight: "#ffffff",

            correctLevel: QRCode.CorrectLevel.M

        });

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


/* =========================================
   30-MINUTE COUNTDOWN
========================================= */

function startCountdown() {

    clearInterval(countdownInterval);

    countdownInterval =
        setInterval(updateCountdown, 1000);

    updateCountdown();

}

function updateCountdown() {

    const remaining =
        expiresAt - (Date.now() + serverOffset);

    if (remaining <= 0) {

        $("payment-countdown").textContent =
            "00:00";

        $("timer-progress").style.width = "0%";

        $("submit-payment-button").disabled = true;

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

    const progress =
        Math.max(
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

        return "Screenshot must be smaller than 5 MB.";

    }

    return null;

}


/* =========================================
   SCREENSHOT PREVIEW
========================================= */

$("payment-screenshot").addEventListener(
    "change",
    () => {

        const file =
            $("payment-screenshot").files[0];

        const preview =
            $("screenshot-preview");

        if (previewURL) {

            URL.revokeObjectURL(previewURL);

            previewURL = null;

        }

        preview.hidden = true;

        preview.removeAttribute("src");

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
   SUBMIT PAYMENT SCREENSHOT
========================================= */

$("payment-proof-form").addEventListener(
    "submit",
    async (event) => {

        event.preventDefault();

        if (isSubmitting) return;

        const message =
            $("payment-form-message");

        const button =
            $("submit-payment-button");

        message.textContent = "";

        if (!paymentDetails?.payment_enabled) {

            message.textContent =
                "Payments are currently disabled.";

            return;

        }

        if (
            expiresAt <=
            Date.now() + serverOffset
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

            message.style.color = "#ff6464";

            return;

        }

        if (!$("payment-confirm-checkbox").checked) {

            message.textContent =
                "Please confirm your payment.";

            return;

        }

        isSubmitting = true;

        button.disabled = true;

        button.textContent =
            "Uploading Screenshot...";

        message.textContent =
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
                    cache: "no-store"
                }
            );

            const result =
                await response.json();

            if (!response.ok || !result.success) {

                throw new Error(
                    result.error ||
                    "Payment submission failed."
                );

            }

            showSuccess();

        } catch (error) {

            message.textContent =
                error.message +
                " If you have paid, do not pay again.";

            message.style.color = "#ff6464";

        } finally {

            isSubmitting = false;

            button.textContent =
                "Submit Payment Proof";

            button.disabled =
                expiresAt <= Date.now() + serverOffset;

            if (button.disabled &&
                $("payment-success").hidden) {

                showExpired();

            }

        }

    }
);


/* =========================================
   CLEANUP
========================================= */

window.addEventListener("pagehide", () => {

    if (previewURL) {

        URL.revokeObjectURL(previewURL);

    }

});


/* =========================================
   START PAYMENT PAGE
========================================= */

initializePayment();
