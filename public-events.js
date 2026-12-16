
// ALONG - PUBLIC EVENT LISTING

const publicEventsGrid =
    document.getElementById("events-grid");

function makeElement(tag, className, text) {

    const element = document.createElement(tag);

    if (className) {
        element.className = className;
    }

    if (text !== undefined) {
        element.textContent = text;
    }

    return element;
}

function formatEventDate(value) {

    return new Date(value).toLocaleString("en-IN", {
        timeZone: "Asia/Kolkata",
        day: "numeric",
        month: "long",
        year: "numeric",
        hour: "numeric",
        minute: "2-digit"
    });
}

function showEmptyState(title, description) {

    publicEventsGrid.replaceChildren();

    const box = makeElement("div", "empty-state");

    box.append(
        makeElement("span", "", "✳"),
        makeElement("h3", "", title),
        makeElement("p", "", description)
    );

    publicEventsGrid.appendChild(box);
}

async function loadPublicEvents() {

    showEmptyState(
        "Loading events...",
        "Discover your next Along experience."
    );

    try {

        const { data, error } =
            await supabaseClient
                .from("events")
                .select(
                    "id,title,description,venue,event_date," +
                    "registration_deadline,banner_url," +
                    "event_type,price,status"
                )
                .eq("status", "open")
                .gt("event_date", new Date().toISOString())
                .order("event_date", { ascending: true });

        if (error) throw error;

        const availableEvents = data.filter(event => {

            return !event.registration_deadline ||
                new Date(event.registration_deadline) > new Date();

        });

        if (!availableEvents.length) {

            showEmptyState(
                "Something exciting is coming.",
                "Stay tuned for our upcoming events."
            );

            return;
        }

        publicEventsGrid.replaceChildren();

        availableEvents.forEach(renderPublicEvent);

    } catch (error) {

        console.error("Public events error:", error);

        showEmptyState(
            "Unable to load events.",
            "Please refresh the page and try again."
        );
    }
}

function renderPublicEvent(event) {

    const card = makeElement(
        "article", "public-event-card"
    );

    let validPoster = false;

    if (event.banner_url) {

        try {

            const url = new URL(event.banner_url);

            validPoster =
                url.origin === new URL(SUPABASE_URL).origin &&
                url.pathname.startsWith(
                    "/storage/v1/object/public/event-posters/"
                );

        } catch {
            validPoster = false;
        }
    }

    if (validPoster) {

        const image = makeElement(
            "img", "public-event-poster"
        );

        image.src = event.banner_url;
        image.alt = event.title;
        image.loading = "lazy";

        card.appendChild(image);

    } else {

        card.appendChild(
            makeElement(
                "div",
                "public-poster-placeholder",
                "along."
            )
        );
    }

    const body = makeElement(
        "div", "public-event-body"
    );

    body.append(
        makeElement(
            "span",
            "registration-status",
            "REGISTRATIONS OPEN"
        ),

        makeElement("h3", "", event.title),

        makeElement(
            "p",
            "public-event-description",
            event.description
        ),

        makeElement(
            "p",
            "public-event-detail",
            "◷ " + formatEventDate(event.event_date)
        ),

        makeElement(
            "p",
            "public-event-detail",
            "⌖ " + event.venue
        )
    );

    if (event.registration_deadline) {

        body.appendChild(
            makeElement(
                "p",
                "public-event-deadline",
                "Register before: " +
                formatEventDate(event.registration_deadline)
            )
        );
    }

    const footer = makeElement(
        "div", "public-event-footer"
    );

    const price = event.event_type === "free"
        ? "FREE"
        : Number(event.price).toLocaleString("en-IN", {
            style: "currency",
            currency: "INR",
            maximumFractionDigits: 2
        });

    footer.appendChild(
        makeElement(
            "strong",
            "public-event-price",
            price
        )
    );

    const registerButton = makeElement(
        "button",
        "register-button",
        "Register Now ↗"
    );

    registerButton.type = "button";

registerButton.addEventListener("click", () => {
    window.location.href =
        "register.html?id=" +
        encodeURIComponent(event.id);
});

    footer.appendChild(registerButton);

    body.appendChild(footer);
    card.appendChild(body);

    publicEventsGrid.appendChild(card);
}

loadPublicEvents();
