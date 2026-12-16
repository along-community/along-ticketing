
// ALONG CORE TEAM AUTHENTICATION

const loginForm = document.getElementById("login-form");
const loginButton = document.getElementById("login-button");
const loginMessage = document.getElementById("login-message");
const passwordInput = document.getElementById("password");
const togglePassword = document.getElementById("toggle-password");

// Show or hide password
togglePassword.addEventListener("click", () => {
    const hidden = passwordInput.type === "password";

    passwordInput.type = hidden ? "text" : "password";
    togglePassword.textContent = hidden ? "Hide" : "Show";
});

// Display login messages
function showMessage(message, success = false) {
    loginMessage.textContent = message;
    loginMessage.style.color = success
        ? "#3bfafe"
        : "#ff6b6b";
}

// Login form
loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const email = document
        .getElementById("email").value.trim();

    const password = passwordInput.value;

    loginButton.disabled = true;
    loginButton.textContent = "Signing in...";
    loginMessage.textContent = "";

    try {

        // Verify login credentials
        const { data, error } =
            await supabaseClient.auth.signInWithPassword({
                email,
                password
            });

       if (error || !data.user) {
    console.error("Supabase login error:", error);
    showMessage(error?.message || "User not found.");
    return;
}

        // Verify core team role
        const { data: role, error: roleError } =
            await supabaseClient.rpc("get_admin_role");

        if (roleError || ![
            "super_admin",
            "admin",
            "scanner"
        ].includes(role)) {

            await supabaseClient.auth.signOut();

            showMessage(
                "Access denied. Authorised core members only."
            );

            return;
        }

        showMessage(
            "Login successful. Core team access verified.",
            true
        );

        if (role === "super_admin" || role === "admin") {
    window.location.replace("admin.html");
} else {
    showMessage("Scanner portal is not available yet.");
}

    } catch (error) {

        showMessage(
            "Something went wrong. Please try again."
        );

    } finally {

        loginButton.disabled = false;
        loginButton.textContent = "Sign In ↗";

    }
});
