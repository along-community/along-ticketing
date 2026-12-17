// ALONG - PRIVATE ADMIN TICKET PREVIEW AND PDF DOWNLOADS
"use strict";

const $ = id => document.getElementById(id);
const grid = $("ticket-grid");
const filter = $("ticket-filter");
const downloadAll = $("download-all-tickets");
const refreshButton = $("refresh-tickets-button");
const generateButton = $("generate-tickets-button");
const printButton = $("print-tickets-button");
const message = $("ticket-status-message");

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const payloadPattern = /^ALONG:TICKET:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;
const bookingId = new URLSearchParams(location.search).get("id");
const qrSize = 330;
let booking = null;
let loading = false;
let busy = false;
let signedOut = false;
let qrCache = new Map();
let qrFailures = new Set();

function text(id, value) {
$(id).textContent = String(value ?? "—");
}
function say(value = "", state = "") {
message.textContent = value;
if (state) message.dataset.state = state;
else delete message.dataset.state;
}
function showState(activeId) {
["ticket-loading", "ticket-error", "ticket-content"].forEach(id => {
$(id).hidden = id !== activeId;
});
}
function clearTicketData() {
booking = null;
qrCache.clear();
qrFailures.clear();
grid.replaceChildren();
}
function showError(value) {
clearTicketData();
text("ticket-error-message", value);
showState("ticket-error");
}
function formatDate(value) {
return new Intl.DateTimeFormat("en-IN", {
timeZone: "Asia/Kolkata",
weekday: "short",
day: "numeric",
month: "long",
year: "numeric",
hour: "numeric",
minute: "2-digit",
timeZoneName: "short"
}).format(new Date(value));
}
function kind(ticket) {
return ticket.ticket_type === "group" ? "Group Ticket" : "Individual Ticket";
}
function admission(ticket, data) {
if (ticket.ticket_type === "group") {
return "Group admission · " + data.attendee_count + " attendees";
}
return "Attendee " + ticket.attendee_number + " of " +
data.attendee_count + " · 1 entry";
}
function expectedTicketCount(data) {
return data.attendee_count + (data.attendee_count > 1 ? 1 : 0);
}
function completeSet(data) {
return Boolean(data && data.tickets.length === expectedTicketCount(data));
}
function eventAllowsTickets(data) {
return Boolean(data && data.booking_status === "confirmed" &&
["open", "closed"].includes(data.event_status));
}
function canGenerateMissing(data) {
return eventAllowsTickets(data) && !completeSet(data) &&
new Date(data.event_date).getTime() > Date.now();
}
function availableTicket(ticket, data = booking) {
return Boolean(data && completeSet(data) && eventAllowsTickets(data) &&
ticket.ticket_status === "valid");
}
function validTickets(data = booking) {
return data ? data.tickets.filter(t => availableTicket(t, data)) : [];
}
function visibleTickets() {
if (!booking) return [];
return booking.tickets.filter(t =>
filter.value === "all" || t.ticket_type === filter.value);
}
function pdfConstructor() {
return typeof window.jspdf?.jsPDF === "function" ? window.jspdf.jsPDF : null;
}
function qrLibraryReady() {
return typeof window.QRCode === "function";
}

// Validate the authorized backend response before rendering or exporting.
// No QR credentials are written into the URL, local storage or console.
function validateBooking(data) {
if (!data?.success ||
typeof data.booking_id !== "string" ||
data.booking_id.toLowerCase() !== bookingId.toLowerCase() ||
!uuidPattern.test(String(data.event_id || "")) ||
data.booking_status !== "confirmed" ||
typeof data.event_name !== "string" || !data.event_name.trim() ||
typeof data.event_venue !== "string" ||
typeof data.primary_attendee !== "string" ||
!Number.isFinite(new Date(data.event_date).getTime()) ||
!Number.isSafeInteger(data.attendee_count) ||
data.attendee_count < 1 || data.attendee_count > 100 ||
!Array.isArray(data.tickets) ||
data.tickets.length > expectedTicketCount(data)) {
throw new Error("The booking or ticket details are incomplete.");
}

const ids = new Set(), qrTokens = new Set(), codes = new Set(), numbers = new Set();
let groups = 0;

data.tickets.forEach(ticket => {
    if (!ticket || !uuidPattern.test(String(ticket.ticket_id || "")) ||
        !["individual", "group"].includes(ticket.ticket_type) ||
        !["valid", "used", "cancelled"].includes(ticket.ticket_status) ||
        typeof ticket.ticket_code !== "string" || !ticket.ticket_code.trim() ||
        ticket.ticket_code.length > 100 ||
        typeof ticket.attendee_name !== "string" || !ticket.attendee_name.trim() ||
        typeof ticket.qr_payload !== "string" || !payloadPattern.test(ticket.qr_payload)) {
        throw new Error("A ticket contains invalid information.");
    }

    const id = ticket.ticket_id.toLowerCase();
    const token = ticket.qr_payload.toLowerCase();
    const code = ticket.ticket_code.toLowerCase();
    if (ids.has(id) || qrTokens.has(token) || codes.has(code)) {
        throw new Error("Duplicate ticket information detected.");
    }
    ids.add(id); qrTokens.add(token); codes.add(code);

    if (ticket.ticket_type === "group") {
        groups++;
        if (groups > 1 || data.attendee_count === 1 || ticket.attendee_number != null) {
            throw new Error("Invalid group ticket.");
        }
    } else {
        const number = ticket.attendee_number;
        if (!Number.isSafeInteger(number) || number < 1 ||
            number > data.attendee_count || numbers.has(number)) {
            throw new Error("Individual ticket numbering is invalid.");
        }
        numbers.add(number);
    }
});

if (completeSet(data) &&
    (numbers.size !== data.attendee_count ||
        groups !== (data.attendee_count > 1 ? 1 : 0))) {
    throw new Error("Ticket counts do not match this booking.");
}

// The master ticket is displayed first, followed by attendee order.
data.tickets.sort((a, b) =>
    (a.ticket_type === "group" ? 0 : a.attendee_number) -
    (b.ticket_type === "group" ? 0 : b.attendee_number));
return data;

}

// AUTHENTICATION
async function initialize() {
try {
const { data, error } = await supabaseClient.auth.getUser();
if (error || !data?.user) {
location.replace("admin-login.html");
return;
}

    const role = await supabaseClient.rpc("is_event_admin");
    if (role.error || role.data !== true) {
        location.replace("admin-login.html");
        return;
    }

    if (!bookingId || !uuidPattern.test(bookingId)) {
        showError("No valid booking was selected. Open tickets from Manage Registrations.");
        return;
    }

    await loadTickets();
} catch {
    showError("Unable to verify admin access. Please sign in again.");
}

}

// LOAD PRIVATE TICKET DATA
async function loadTickets() {
if (loading || signedOut) return false;
loading = true;
clearTicketData();
showState("ticket-loading");
updateControls();

try {
    const { data, error } = await supabaseClient.rpc("get_booking_ticket_details", {
        p_registration_id: bookingId
    });

    if (signedOut) return false;
    if (error) throw new Error("Unable to retrieve the authorized booking. Check admin access.");

    booking = validateBooking(data);

    $("back-to-registrations").href =
        "manage-registrations.html?id=" + encodeURIComponent(booking.event_id);

    text("ticket-summary-event", booking.event_name);
    text("ticket-summary-primary", booking.primary_attendee);
    text("ticket-summary-date", formatDate(booking.event_date));
    text("ticket-summary-venue", booking.event_venue);
    text("ticket-summary-attendees", booking.attendee_count);
    text("ticket-summary-count", booking.tickets.length);
    text("ticket-booking-id", booking.booking_id);

    const status = $("ticket-summary-status");
    const eventAvailable = eventAllowsTickets(booking);
    status.textContent = eventAvailable ? "Confirmed" : "Event unavailable";
    status.dataset.status = eventAvailable ? "confirmed" : "unavailable";

    showState("ticket-content");
    renderTickets();
    showOverviewMessage();
    return true;

} catch (error) {
    showError(error?.message || "Unable to load tickets.");
    return false;
} finally {
    loading = false;
    updateControls();
}

}

function showOverviewMessage() {
if (!booking) return;
if (!eventAllowsTickets(booking)) {
say("This event is not available for ticket admission. Downloads are disabled.", "error");
} else if (!completeSet(booking)) {
say(canGenerateMissing(booking)
? "This booking has missing tickets. Generate the missing tickets before downloading."
: "The ticket set is incomplete. Contact the Along team.", "error");
} else if (!qrLibraryReady()) {
say("The QR library could not load. Refresh the page before downloading tickets.", "error");
} else if (qrFailures.size) {
say("A QR code could not be rendered. Refresh before downloading.", "error");
} else if (!pdfConstructor()) {
say("The PDF library could not load. You can use Print Tickets to save a PDF.", "error");
} else if (validTickets().length !== booking.tickets.length) {
say("Used or cancelled tickets cannot be downloaded. Only valid tickets are available.");
} else {
say("Tickets are ready. Keep admission QR codes private.", "success");
}
}

// QR GENERATION: local browser canvas only
function getQrCanvas(ticket) {
if (qrCache.has(ticket.ticket_id)) return qrCache.get(ticket.ticket_id);
if (!qrLibraryReady() || !payloadPattern.test(ticket.qr_payload)) {
throw new Error("QR generation is unavailable.");
}

const holder = document.createElement("div");
new window.QRCode(holder, {
    text: ticket.qr_payload,
    width: qrSize,
    height: qrSize,
    colorDark: "#000000",
    colorLight: "#ffffff",
    correctLevel: window.QRCode.CorrectLevel.M
});

const generated = holder.querySelector("canvas");
if (!generated || generated.width !== qrSize || generated.height !== qrSize) {
    throw new Error("This browser could not generate a QR canvas.");
}

// Store a private local copy; do not keep the library's extra image elements.
const qr = document.createElement("canvas");
qr.width = qrSize;
qr.height = qrSize;
const context = qr.getContext("2d");
if (!context) throw new Error("QR canvas is unavailable.");
context.drawImage(generated, 0, 0);
qrCache.set(ticket.ticket_id, qr);
qrFailures.delete(ticket.ticket_id);
return qr;

}

function renderTicket(ticket) {
const card = $("event-ticket-template").content.firstElementChild.cloneNode(true);
const find = cls => card.querySelector("." + cls);
const set = (cls, value) => { find(cls).textContent = String(value ?? "—"); };
card.dataset.ticketId = ticket.ticket_id;
card.dataset.ticketType = ticket.ticket_type;

set("ticket-type-badge", kind(ticket));
set("ticket-event-name", booking.event_name);
set("ticket-event-date", formatDate(booking.event_date));
set("ticket-event-venue", booking.event_venue);
set("ticket-attendee-label", ticket.ticket_type === "group" ? "PRIMARY ATTENDEE" : "ATTENDEE");
set("ticket-attendee-name", ticket.attendee_name);
set("ticket-quantity", admission(ticket, booking));
set("ticket-code", ticket.ticket_code);

const statusBadge = find("ticket-status-badge");
const frame = find("ticket-qr-frame");
const qrArea = find("ticket-qr-code");
frame.style.padding = "28px";
const button = find("download-ticket-button");

let exportable = false;
if (availableTicket(ticket)) {
    try {
        const qr = getQrCanvas(ticket);
        const preview = document.createElement("canvas");
        preview.width = qr.width;
        preview.height = qr.height;
        preview.style.width = "192px";
        preview.style.maxWidth = "100%";
        preview.style.height = "auto";
        preview.setAttribute("role", "img");
        preview.setAttribute("aria-label", kind(ticket) + " admission QR code");
        preview.getContext("2d").drawImage(qr, 0, 0);
        qrArea.append(preview);
        statusBadge.textContent = "VALID TICKET";
        statusBadge.dataset.status = "valid";
        exportable = true;
    } catch {
        qrFailures.add(ticket.ticket_id);
        frame.hidden = true;
        set("ticket-qr-hint", "QR could not be generated. Refresh the page.");
        statusBadge.textContent = "QR UNAVAILABLE";
        statusBadge.dataset.status = "cancelled";
    }
} else {
    frame.hidden = true;
    if (!eventAllowsTickets(booking) || !completeSet(booking)) {
        set("ticket-qr-hint", "This booking is not available for admission.");
        statusBadge.textContent = "UNAVAILABLE";
        statusBadge.dataset.status = "cancelled";
    } else if (ticket.ticket_status === "used") {
        set("ticket-qr-hint", "This admission has already been used.");
        statusBadge.textContent = "USED";
        statusBadge.dataset.status = "used";
    } else {
        set("ticket-qr-hint", "This admission ticket has been cancelled.");
        statusBadge.textContent = "CANCELLED";
        statusBadge.dataset.status = "cancelled";
    }
}

card.dataset.exportable = String(exportable);
button.disabled = !exportable || !pdfConstructor() || busy || loading;
button.addEventListener("click", () => downloadTickets([ticket]));
return card;

}

function renderTickets() {
grid.replaceChildren();
const visible = visibleTickets();
$("ticket-empty-state").hidden = visible.length > 0;

text("ticket-empty-title", booking?.tickets.length
    ? "No tickets match this filter" : "No tickets available");

text("ticket-empty-message", booking?.tickets.length
    ? "Choose All Tickets to view the complete booking."
    : "Generate missing tickets if this confirmed booking is still eligible.");

visible.forEach(ticket => grid.append(renderTicket(ticket)));
updateControls();

}

function updateControls() {
const disabled = loading || busy || signedOut;
grid.setAttribute("aria-busy", String(disabled));
refreshButton.disabled = disabled || !booking;
filter.disabled = disabled || !booking;
generateButton.hidden = !canGenerateMissing(booking);
generateButton.disabled = disabled || !canGenerateMissing(booking);

const available = validTickets();
const hasPdf = Boolean(pdfConstructor());
const allAvailable = Boolean(booking && available.length === booking.tickets.length);
downloadAll.disabled = disabled || !available.length || !hasPdf ||
    !qrLibraryReady() || qrFailures.size > 0;
downloadAll.textContent = allAvailable
    ? "↓ Download All Tickets (PDF)"
    : "↓ Download Valid Tickets (PDF)";

let visiblePrintable = 0;
grid.querySelectorAll(".event-ticket").forEach(card => {
    const exportable = card.dataset.exportable === "true";
    if (exportable) visiblePrintable++;
    const button = card.querySelector(".download-ticket-button");
    button.disabled = disabled || !exportable || !hasPdf;
});
printButton.disabled = disabled || !visiblePrintable;
printButton.textContent = "Print Visible Tickets";

}

// ADMIN REPAIR: idempotent generation for previously confirmed eligible bookings
async function generateMissingTickets() {
if (busy || loading || signedOut || !canGenerateMissing(booking)) return;
if (!window.confirm("Generate the missing tickets for this confirmed booking? Existing tickets will be retained.")) return;
busy = true;
updateControls();
say("Generating missing tickets...");

try {
    const { data, error } = await supabaseClient.rpc("generate_booking_tickets", {
        p_registration_id: bookingId
    });
    if (error || !data?.success) {
        throw new Error(error?.message || "Ticket generation was not confirmed.");
    }
    const loaded = await loadTickets();
    if (loaded && completeSet(booking)) say("Ticket generation completed.", "success");
} catch (error) {
    say("Unable to confirm generation: " + (error?.message || "Unknown error") +
        " Refresh before retrying.", "error");
} finally {
    busy = false;
    updateControls();
}

}

// PDF: draw the ticket into a high-resolution local canvas.
// Canvas preserves browser-supported Unicode text, including Indian names.
// Printed PDFs are image-based, while the HTML print fallback preserves text.
const PDF_THEME = {
background: "#101326",
surface: "#070914",
cyan: "#3bfafe",
white: "#ffffff",
muted: "#b7bfd1",
green: "#4ade80",
border: "#334456"
};
const PDF_FONT = 'Arial, "Noto Sans Devanagari", "Noto Sans", sans-serif';
const PDF_MONO = 'Consolas, "Courier New", monospace';

function graphemes(value) {
if (typeof Intl.Segmenter === "function") {
return Array.from(new Intl.Segmenter(undefined, { granularity: "grapheme" })
.segment(value), item => item.segment);
}
return Array.from(value);
}
function wrapText(context, value, maxWidth, font) {
context.font = font;
const words = String(value ?? "").trim().split(/\s+/u).filter(Boolean);
const lines = [];
let line = "";

for (const word of words) {
    const combined = line ? line + " " + word : word;
    if (context.measureText(combined).width <= maxWidth) {
        line = combined;
        continue;
    }

    if (line) {
        lines.push(line);
        line = "";
    }

    if (context.measureText(word).width <= maxWidth) {
        line = word;
        continue;
    }

    // Break long references or words without removing any characters.
    for (const character of graphemes(word)) {
        if (line && context.measureText(line + character).width > maxWidth) {
            lines.push(line);
            line = "";
        }
        line += character;
    }
}
if (line) lines.push(line);
return lines.length ? lines : ["—"];

}

function buildTicketCanvas(ticket, data) {
if (!availableTicket(ticket, data)) throw new Error("This ticket is not eligible for download.");

const canvas = document.createElement("canvas");
const width = 1000;
const margin = 64;
const contentWidth = width - margin * 2;
canvas.width = width;
canvas.height = 1;
const ctx = canvas.getContext("2d");
if (!ctx) throw new Error("PDF canvas unavailable.");

const theme = PDF_THEME;
const ops = [];
const font = (size, weight = 400, family = PDF_FONT) =>
    weight + " " + size + "px " + family;

function block(value, left, top, maxWidth, options = {}) {
    const size = options.size || 28;
    const face = font(size, options.weight || 400, options.family || PDF_FONT);
    const lineHeight = Math.ceil(size * (options.lineHeight || 1.3));
    const lines = wrapText(ctx, value, maxWidth, face);

    ops.push(() => {
        ctx.font = face;
        ctx.fillStyle = options.color || theme.white;
        ctx.textBaseline = "top";
        ctx.textAlign = options.align || "left";
        const x = options.align === "center" ? left + maxWidth / 2 :
            options.align === "right" ? left + maxWidth : left;
        lines.forEach((line, index) => {
            ctx.fillText(line, x, top + index * lineHeight);
        });
    });
    return top + lines.length * lineHeight;
}

function box(x, y, w, h, radius, fill, stroke = null) {
    ops.push(() => {
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, radius);
        else ctx.rect(x, y, w, h);
        ctx.fillStyle = fill;
        ctx.fill();
        if (stroke) {
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 2;
            ctx.stroke();
        }
    });
}

function rule(y, dashed = false) {
    ops.push(() => {
        ctx.save();
        ctx.strokeStyle = theme.border;
        ctx.lineWidth = 2;
        ctx.setLineDash(dashed ? [12, 12] : []);
        ctx.beginPath();
        ctx.moveTo(margin, y);
        ctx.lineTo(width - margin, y);
        ctx.stroke();
        ctx.restore();
    });
}

// Header wordmark and ticket type.
ops.push(() => {
    ctx.textBaseline = "top";
    ctx.textAlign = "left";
    ctx.font = font(78, 800);
    ctx.fillStyle = theme.white;
    ctx.fillText("along", margin, 52);
    const brandWidth = ctx.measureText("along").width;
    ctx.fillStyle = theme.cyan;
    ctx.fillText(".", margin + brandWidth, 52);
});
box(width - margin - 322, 63, 322, 52, 24, "#152b3a", theme.cyan);
block(kind(ticket).toUpperCase(), width - margin - 310, 76, 298, {
    size: 21, weight: 700, color: theme.cyan, align: "center"
});

// Event details, wrapped instead of truncated.
let y = 158;
y = block(data.event_name, margin, y, contentWidth, { size: 53, weight: 700 }) + 17;
y = block(formatDate(data.event_date), margin, y, contentWidth, {
    size: 29, color: theme.muted
}) + 8;
y = block("Venue: " + data.event_venue, margin, y, contentWidth, {
    size: 29, color: theme.muted
}) + 34;

// Attendee detail panel.
const panelPadding = 28;
const panelWidth = contentWidth - panelPadding * 2;
const nameFace = font(43, 700);
const nameLines = wrapText(ctx, ticket.attendee_name, panelWidth, nameFace);
const quantityLines = wrapText(ctx, admission(ticket, data), panelWidth, font(27, 600));
const panelHeight = panelPadding * 2 + 31 + 10 +
    nameLines.length * Math.ceil(43 * 1.3) + 12 +
    quantityLines.length * Math.ceil(27 * 1.3);
box(margin, y, contentWidth, panelHeight, 20, theme.surface, theme.border);

let detailY = y + panelPadding;
detailY = block(ticket.ticket_type === "group" ? "PRIMARY ATTENDEE" : "ATTENDEE",
    margin + panelPadding, detailY, panelWidth, {
        size: 23, weight: 700, color: theme.cyan
    }) + 10;
detailY = block(ticket.attendee_name, margin + panelPadding, detailY, panelWidth, {
    size: 43, weight: 700
}) + 12;
block(admission(ticket, data), margin + panelPadding, detailY, panelWidth, {
    size: 27, weight: 600, color: theme.cyan
});

y += panelHeight + 40;
rule(y, true);
y += 35;

// High-contrast QR. 56px of quiet space on every side.
const qr = getQrCanvas(ticket);
const frameSize = qrSize + 112;
const frameX = (width - frameSize) / 2;
const frameY = y;
box(frameX, frameY, frameSize, frameSize, 18, "#ffffff");
ops.push(() => {
    ctx.save();
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(qr, frameX + 56, frameY + 56, qrSize, qrSize);
    ctx.restore();
});

y += frameSize + 23;
y = block("Present this QR code at the entrance.", margin, y, contentWidth, {
    size: 25, color: theme.muted, align: "center"
}) + 12;
y = block("VALID TICKET", margin, y, contentWidth, {
    size: 24, weight: 700, color: theme.green, align: "center"
}) + 28;

rule(y);
y += 22;
y = block("TICKET REFERENCE", margin, y, contentWidth, {
    size: 22, color: theme.muted, align: "center"
}) + 10;
y = block(ticket.ticket_code, margin, y, contentWidth, {
    size: 24, family: PDF_MONO, align: "center"
}) + 19;
y = block("Single entry per attendee. Keep your ticket private.", margin, y, contentWidth, {
    size: 22, color: theme.muted, align: "center"
}) + 48;

const height = Math.ceil(y);
// Fail rather than silently cut off information or make a QR too small.
if (height > 2800) {
    throw new Error("Ticket details are too long for a readable PDF. Use Print Tickets or shorten the event details.");
}

canvas.height = height;
ctx.fillStyle = theme.background;
ctx.fillRect(0, 0, width, height);
ctx.fillStyle = theme.cyan;
ctx.fillRect(0, 0, width, 8);

ops.forEach(draw => draw());
return canvas;

}

function fileName(tickets, data) {
const stem = "along-tickets-" + data.booking_id.slice(0, 8);
if (tickets.length !== 1) return stem + ".pdf";
const ticket = tickets[0];
return stem + (ticket.ticket_type === "group"
? "-group" : "-attendee-" + ticket.attendee_number) + ".pdf";
}

async function downloadTickets(tickets) {
if (busy || loading || signedOut || !booking || !Array.isArray(tickets) || !tickets.length) return;
const snapshot = booking;

if (tickets.some(t => !snapshot.tickets.includes(t) || !availableTicket(t, snapshot))) {
    say("Only valid tickets from a complete booking can be downloaded.", "error");
    return;
}

const JsPDF = pdfConstructor();
if (!JsPDF) {
    say("PDF library unavailable. Use Print Visible Tickets to save a PDF.", "error");
    return;
}

busy = true;
updateControls();

try {
    const pdf = new JsPDF({ orientation: "portrait", unit: "mm", format: "a4", compress: true });
    pdf.setProperties({ title: "Along Event Tickets", author: "Along Community" });

    for (let i = 0; i < tickets.length; i++) {
        if (signedOut || booking !== snapshot) throw new Error("Ticket session closed.");
        say("Preparing ticket " + (i + 1) + " of " + tickets.length + "...");
        await new Promise(resolve => setTimeout(resolve, 0));

        if (signedOut || booking !== snapshot) throw new Error("Ticket session closed.");
        const artwork = buildTicketCanvas(tickets[i], snapshot);

        // Center a ticket on an A4 sheet; retain sufficient QR size.
        const pageW = pdf.internal.pageSize.getWidth();
        const pageH = pdf.internal.pageSize.getHeight();
        const scale = Math.min(125 / artwork.width, (pageH - 24) / artwork.height);
        if (qrSize * scale < 30) {
            throw new Error("The QR would be too small. Use the print fallback.");
        }
        const w = artwork.width * scale;
        const h = artwork.height * scale;
        const x = (pageW - w) / 2;
        const y = (pageH - h) / 2;
        if (i > 0) pdf.addPage();
        pdf.addImage(artwork.toDataURL("image/png"), "PNG", x, y, w, h, undefined, "FAST");
        // Release the large per-page canvas after embedding.
        artwork.width = 1;
        artwork.height = 1;
    }

    if (signedOut || booking !== snapshot) throw new Error("Ticket session closed.");
    pdf.save(fileName(tickets, snapshot));
    say("PDF prepared. Check your browser downloads.", "success");
} catch (error) {
    if (!signedOut) say(error?.message || "Unable to create PDF. Use Print Visible Tickets.", "error");
} finally {
    busy = false;
    updateControls();
}

}

// PRINT: print the visible preview; the browser can save it as a PDF.
function printVisibleTickets() {
if (busy || loading || signedOut || !booking ||
!grid.querySelector('.event-ticket[data-exportable="true"]')) return;
window.print();
}

// EVENT LISTENERS
filter.addEventListener("change", () => {
if (!loading && !busy && booking) {
renderTickets();
showOverviewMessage();
}
});
refreshButton.addEventListener("click", () => {
if (!busy && !loading && !signedOut) loadTickets();
});
generateButton.addEventListener("click", generateMissingTickets);
downloadAll.addEventListener("click", () => downloadTickets(validTickets()));
printButton.addEventListener("click", printVisibleTickets);

supabaseClient.auth.onAuthStateChange(event => {
if (event === "SIGNED_OUT") {
signedOut = true;
clearTicketData();
showState("ticket-loading");
location.replace("admin-login.html");
}
});

initialize();
