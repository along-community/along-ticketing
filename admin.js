
// ALONG ADMIN DASHBOARD

const dashboard = document.getElementById("dashboard");
const loadingScreen = document.getElementById("loading-screen");
const dashboardMessage = document.getElementById("dashboard-message");

const currency = new Intl.NumberFormat("en-IN", {
    style: "currency",
    currency: "INR",
    maximumFractionDigits: 2
});

function setValue(id, value) {
    document.getElementById(id).textContent = value;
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

        if (roleError || ![
            "super_admin",
            "admin"
        ].includes(role)) {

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

        if (profileError) {
            throw profileError;
        }

        setValue("admin-name", profile.full_name);

        setValue(
            "admin-role",
            profile.role.replaceAll("_", " ").toUpperCase()
        );

        loadingScreen.hidden = true;
        dashboard.hidden = false;

        await loadDashboard();

    } catch (error) {

        console.error(error);

        loadingScreen.textContent =
            "Unable to verify access. Please refresh or sign in again.";

    }
}

// FETCH ALL VERIFIED PAYMENT AMOUNTS

async function getVerifiedRevenue() {

    let total = 0;
    let offset = 0;
    const pageSize = 500;

    while (true) {

        const { data, error } =
            await supabaseClient
                .from("payments")
                .select("amount")
                .eq("status", "verified")
                .order("id")
                .range(offset, offset + pageSize - 1);

        if (error) throw error;

        total += data.reduce(
            (sum, payment) => sum + Number(payment.amount),
            0
        );

        if (data.length < pageSize) break;

        offset += pageSize;
    }

    return total;
}

// FETCH DASHBOARD STATISTICS

async function loadDashboard() {

    const refreshButton =
        document.getElementById("refresh-button");

    refreshButton.disabled = true;

    dashboardMessage.textContent =
        "Loading dashboard information...";

    try {

        const results = await Promise.all([

            supabaseClient
                .from("events")
                .select("*", { count: "exact", head: true }),

            supabaseClient
                .from("registrations")
                .select("*", { count: "exact", head: true }),

            supabaseClient
                .from("registrations")
                .select("*", { count: "exact", head: true })
                .eq("status", "confirmed"),

            supabaseClient
                .from("check_ins")
                .select("*", { count: "exact", head: true }),

            supabaseClient
                .from("payments")
                .select("*", { count: "exact", head: true })
                .eq("status", "pending"),

            supabaseClient
                .from("events")
                .select("title, venue, event_date, status")
                .order("created_at", { ascending: false })
                .limit(5)

        ]);

        for (const result of results) {
            if (result.error) throw result.error;
        }

        const revenue = await getVerifiedRevenue();

        setValue("total-events", results[0].count);
        setValue("total-registrations", results[1].count);
        setValue("confirmed-registrations", results[2].count);
        setValue("total-checkins", results[3].count);
        setValue("pending-payments", results[4].count);
        setValue("total-revenue", currency.format(revenue));

        renderRecentEvents(results[5].data);

        dashboardMessage.textContent =
            "Last updated: " + new Date().toLocaleTimeString("en-IN");

    } catch (error) {

        console.error("Dashboard error:", error);

        dashboardMessage.textContent =
            "Unable to load dashboard: " + error.message;

    } finally {

        refreshButton.disabled = false;

    }
}

// DISPLAY RECENT EVENTS SAFELY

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
            event.venue + " · " + date +
            " · " + event.status.toUpperCase();

        row.append(title, details);
        container.appendChild(row);

    });
}

// REFRESH BUTTON

document
    .getElementById("refresh-button")
    .addEventListener("click", loadDashboard);

// LOGOUT BUTTON

document
    .getElementById("logout-button")
    .addEventListener("click", async () => {

        const { error } =
            await supabaseClient.auth.signOut();

        if (error) {
            dashboardMessage.textContent =
                "Unable to sign out. Please try again.";
            return;
        }

        window.location.replace("admin-login.html");

    });

initializeDashboard();
