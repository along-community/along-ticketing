// ALONG - ADMIN DASHBOARD
// INDIVIDUAL & GROUP BOOKING SUPPORT

const dashboard = document.getElementById("dashboard");

const loadingScreen =
    document.getElementById("loading-screen");

const dashboardMessage =
    document.getElementById("dashboard-message");

const refreshButton =
    document.getElementById("refresh-button");

const logoutButton =
    document.getElementById("logout-button");

const currency = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2
});

let dashboardLoading = false;


// DISPLAY VALUES

function setValue(id, value) {

    const element = document.getElementById(id);

    if (!element) {
        throw new Error("Missing dashboard element: " + id);
    }

    element.textContent = value;

}


// VERIFY ADMIN ACCESS

async function initializeDashboard() {

    try {

        const { data, error } =
            await supabaseClient.auth.getUser();

        if (error || !data.user) {

            window.location.replace("admin-login.html");

            return;

        }

        const { data: role, error: roleError } =
            await supabaseClient.rpc("get_admin_role");

        if (
            roleError ||
            !["super_admin", "admin"].includes(role)
        ) {

            await supabaseClient.auth.signOut();

            window.location.replace("admin-login.html");

            return;

        }

        const { data: profile, error: profileError } =
            await supabaseClient
                .from("admins")
                .select("full_name, role")
                .eq("user_id", data.user.id)
                .single();

        if (profileError) throw profileError;

        setValue("admin-name", profile.full_name);

        setValue(
            "admin-role",
            profile.role.replaceAll("_", " ").toUpperCase()
        );

        loadingScreen.hidden = true;

        dashboard.hidden = false;

        await loadDashboard();

    } catch (error) {

        console.error("Access error:", error);

        loadingScreen.textContent =
            "Unable to verify access. Please refresh or sign in again.";

    }

}


// FETCH ALL REGISTRATIONS

async function fetchAllRegistrations() {

    const registrations = [];

    const pageSize = 500;

    let offset = 0;

    while (true) {

        const { data, error } =
            await supabaseClient
                .from("registrations")
                .select(
                    "id,status,attendee_count," +
                    "payment_status,total_amount"
                )
                .order("id")
                .range(offset, offset + pageSize - 1);

        if (error) throw error;

        registrations.push(...data);

        if (data.length < pageSize) break;

        offset += pageSize;

    }

    return registrations;

}


// VALIDATE BOOKING QUANTITY

function getAttendeeCount(registration) {

    const count = Number(registration.attendee_count);

    if (
        !Number.isSafeInteger(count) ||
        count < 1
    ) {

        throw new Error(
            "Invalid attendee count in a booking."
        );

    }

    return count;

}


// VALIDATE PAYMENT AMOUNT

function getAmountInPaise(registration) {

    if (
        registration.total_amount === null ||
        registration.total_amount === undefined ||
        registration.total_amount === ""
    ) {

        return null;

    }

    const amount = Number(registration.total_amount);

    const paise = Math.round(amount * 100);

    if (
        !Number.isFinite(amount) ||
        amount <= 0 ||
        !Number.isSafeInteger(paise)
    ) {

        return null;

    }

    return paise;

}


// FORMAT PAYMENT TOTALS

function formatPaymentTotal(paise, unknownCount) {

    if (unknownCount > 0) {

        return paise > 0
            ? currency.format(paise / 100) + " + ?"
            : "Unknown";

    }

    return currency.format(paise / 100);

}


// CALCULATE GROUP BOOKING STATISTICS

function calculateStatistics(registrations) {

    const stats = {

        totalBookings: registrations.length,

        totalAttendees: 0,

        confirmedAttendees: 0,

        pendingAttendees: 0,

        rejectedAttendees: 0,

        individualBookings: 0,

        groupBookings: 0,

        verifiedRevenuePaise: 0,

        pendingPaymentPaise: 0,

        unknownVerifiedAmounts: 0,

        unknownPendingAmounts: 0

    };

    registrations.forEach(registration => {

        const quantity = getAttendeeCount(registration);


        // BOOKING BREAKDOWN

        if (quantity === 1) {

            stats.individualBookings++;

        } else {

            stats.groupBookings++;

        }


        // ACTIVE ATTENDEES

        if (
            registration.status === "pending" ||
            registration.status === "confirmed"
        ) {

            stats.totalAttendees += quantity;

        }


        // CONFIRMED ATTENDEES

        if (registration.status === "confirmed") {

            stats.confirmedAttendees += quantity;

        }


        // PENDING ATTENDEES

        if (registration.status === "pending") {

            stats.pendingAttendees += quantity;

        }


        // REJECTED ATTENDEES

        if (registration.status === "rejected") {

            stats.rejectedAttendees += quantity;

        }


        // VERIFIED REVENUE

        if (registration.payment_status === "verified") {

            const amount = getAmountInPaise(registration);

            if (amount === null) {

                stats.unknownVerifiedAmounts++;

            } else {

                stats.verifiedRevenuePaise += amount;

            }

        }


        // PENDING PAYMENT AMOUNTS

        if (
            registration.status === "pending" &&
            registration.payment_status === "pending"
        ) {

            const amount = getAmountInPaise(registration);

            if (amount === null) {

                stats.unknownPendingAmounts++;

            } else {

                stats.pendingPaymentPaise += amount;

            }

        }

    });

    return stats;

}


// LOAD DASHBOARD

async function loadDashboard() {

    if (dashboardLoading) return;

    dashboardLoading = true;

    refreshButton.disabled = true;

    dashboardMessage.textContent =
        "Loading dashboard information...";

    try {

        const [
            eventsResult,
            checkInsResult,
            recentEventsResult,
            registrations
        ] = await Promise.all([

            supabaseClient
                .from("events")
                .select("id", {
                    count: "exact",
                    head: true
                }),

            supabaseClient
                .from("check_ins")
                .select("id", {
                    count: "exact",
                    head: true
                }),

            supabaseClient
                .from("events")
                .select(
                    "title,venue,event_date,status"
                )
                .order("created_at", {
                    ascending: false
                })
                .order("id")
                .limit(5),

            fetchAllRegistrations()

        ]);

        if (eventsResult.error) {

            throw eventsResult.error;

        }

        if (checkInsResult.error) {

            throw checkInsResult.error;

        }

        if (recentEventsResult.error) {

            throw recentEventsResult.error;

        }

        const stats = calculateStatistics(registrations);


        // EVENT COUNT

        setValue(
            "total-events",
            eventsResult.count ?? 0
        );


        // BOOKING COUNT

        setValue(
            "total-registrations",
            stats.totalBookings
        );


        // TOTAL ACTIVE ATTENDEES

        setValue(
            "total-attendees",
            stats.totalAttendees
        );


        // CONFIRMED ATTENDEES

        setValue(
            "confirmed-registrations",
            stats.confirmedAttendees
        );


        // PENDING ATTENDEES

        setValue(
            "pending-attendees",
            stats.pendingAttendees
        );


        // CHECK-INS

        setValue(
            "total-checkins",
            checkInsResult.count ?? 0
        );


        // VERIFIED REVENUE

        setValue(
            "total-revenue",
            formatPaymentTotal(
                stats.verifiedRevenuePaise,
                stats.unknownVerifiedAmounts
            )
        );


        // PENDING PAYMENTS

        setValue(
            "pending-payments",
            formatPaymentTotal(
                stats.pendingPaymentPaise,
                stats.unknownPendingAmounts
            )
        );


        // INDIVIDUAL BOOKINGS

        setValue(
            "individual-bookings",
            stats.individualBookings
        );


        // GROUP BOOKINGS

        setValue(
            "group-bookings",
            stats.groupBookings
        );


        // REJECTED ATTENDEES

        setValue(
            "rejected-attendees",
            stats.rejectedAttendees
        );


        // RECENT EVENTS

        renderRecentEvents(recentEventsResult.data);


        // LAST UPDATED

        let updateMessage =
            "Last updated: " +
            new Date().toLocaleTimeString("en-IN", {
                timeZone: "Asia/Kolkata"
            });


        // MISSING HISTORICAL PAYMENT AMOUNTS

        const unknownAmounts =
            stats.unknownVerifiedAmounts +
            stats.unknownPendingAmounts;

        if (unknownAmounts > 0) {

            updateMessage +=
                " · " + unknownAmounts +
                " booking(s) have missing payment amounts. " +
                "Displayed financial totals may be incomplete.";

        }

        dashboardMessage.textContent = updateMessage;

    } catch (error) {

        console.error("Dashboard error:", error);

        dashboardMessage.textContent =
            "Unable to load dashboard: " + error.message;

    } finally {

        dashboardLoading = false;

        refreshButton.disabled = false;

    }

}


// DISPLAY RECENT EVENTS

function renderRecentEvents(events) {

    const container =
        document.getElementById("recent-events");

    container.replaceChildren();

    if (!events.length) {

        const empty = document.createElement("div");

        empty.className = "empty-state";

        empty.textContent = "No events created yet.";

        container.appendChild(empty);

        return;

    }

    events.forEach(event => {

        const row = document.createElement("div");

        row.className = "event-row";

        const title = document.createElement("h3");

        title.textContent = event.title;

        const details = document.createElement("p");

        const date = new Date(event.event_date)
            .toLocaleString("en-IN", {
                timeZone: "Asia/Kolkata"
            });

        details.textContent =
            event.venue + " · " +
            date + " · " +
            String(event.status).toUpperCase();

        row.append(title, details);

        container.appendChild(row);

    });

}


// REFRESH BUTTON

refreshButton.addEventListener(
    "click",
    loadDashboard
);


// LOGOUT BUTTON

logoutButton.addEventListener("click", async () => {

    logoutButton.disabled = true;

    try {

        const { error } =
            await supabaseClient.auth.signOut();

        if (error) throw error;

        window.location.replace("admin-login.html");

    } catch (error) {

        console.error("Logout error:", error);

        dashboardMessage.textContent =
            "Unable to sign out. Please try again.";

        logoutButton.disabled = false;

    }

});


// INITIALIZE DASHBOARD

initializeDashboard();
