// AC v2.0c MENUSTRUCTNMFREDEEM

async function authenticate(
    email,
    otp
) {

    return (
        email === APP_CONFIG.DEV_EMAIL &&
        otp === APP_CONFIG.DEV_OTP
    );
}



async function login() {

    await supabaseClient.auth.signInWithOAuth({

        provider: "google",

        options: {

            redirectTo:
                window.location.origin +
                appUrl(getDefaultLandingPage())

        }
    });
}


async function loginGithub() {

    await supabaseClient.auth.signInWithOAuth({

        provider: "github",

        options: {

            redirectTo:
                window.location.origin +
                appUrl(getDefaultLandingPage())

        }
    });
}


// ======================================================
// EMAIL OTP — fallback sign-in for when Google is slow/
// unavailable, or you're on a device you can't finish a
// magic-link click-through on. Requires the Supabase project's
// "Magic Link" email template to use {{ .Token }} instead of
// {{ .ConfirmationURL }} — a one-time dashboard setting, not
// something this code can configure.
//
// shouldCreateUser: false — only emails with an existing account
// (yours, from Google sign-in) can request a code. Otherwise
// anyone typing an arbitrary email into the box would trigger
// Supabase to email *them* a code and create a stray account.
// ======================================================

async function sendOtpCode() {

    // lower case: Supabase keeps emails in lower case and the lists are compared that way
    const email = document.getElementById("otpEmail").value.trim().toLowerCase();
    const messageEl = document.getElementById("otpMessage");

    if (!email) {
        messageEl.textContent = "Enter your email first";
        return;
    }

    // Same allow-list check used everywhere else in this app — checked
    // here too, not just post-login, so an unauthorized email is never
    // even sent a code in the first place.
    // (ignores capitals, and accepts an owner or a family email, as the sign-in itself does)
    if (!roleForEmail(email)) {
        messageEl.textContent = "This email is not authorized for PWMS.";
        return;
    }

    messageEl.textContent = "Sending code...";

    const { error } = await supabaseClient.auth.signInWithOtp({

        email,

        options: {
            shouldCreateUser: false
        }
    });

    if (error) {
        messageEl.textContent = `Could not send code — ${error.message}`;
        return;
    }

    messageEl.textContent = "Code sent — check your email.";

    document.getElementById("otpCodeRow").style.display = "flex";
}


async function verifyOtpCode() {

    const email = document.getElementById("otpEmail").value.trim().toLowerCase();
    const code = document.getElementById("otpCode").value.trim();
    const messageEl = document.getElementById("otpMessage");

    if (!code) {
        messageEl.textContent = "Enter the code from your email";
        return;
    }

    messageEl.textContent = "Verifying...";

    const { error } = await supabaseClient.auth.verifyOtp({
        email,
        token: code,
        type: "email"
    });

    if (error) {
        messageEl.textContent = `Invalid or expired code — ${error.message}`;
        return;
    }

    // Same allow-list check + redirect the Google flow relies on after
    // its own OAuth redirect lands back on the app — checkAuthentication
    // already handles rejecting a valid-but-not-allow-listed email.
    const authenticated = await checkAuthentication();

    if (authenticated) {
        window.location.href = appUrl(getDefaultLandingPage());
    }
}


async function logout() {

    await supabaseClient.auth.signOut();

    sessionStorage.clear();

    window.location.href =
        appUrl("/login.html");
}


// ---- Who may come in, and as what ----
//
//   OWNER  : an email in APP_CONFIG.ALLOWED_EMAILS. Every page, as before.
//   FAMILY : an email in APP_CONFIG.FAMILY_EMAILS. Read-only, and only the Family summary page.
//
// The DATABASE is what really protects the data: row-level security uses the same two lists
// (private.is_owner() and private.is_family() in the security script), so keep them in step.
// The page restriction further down is for tidiness: it sends a family login straight to
// the one page meant for them instead of a screen of "not allowed" errors.
// An email on both lists is an owner. Emails are compared in lower case.

const FAMILY_HOME_PAGE = "/pages/family-summary.html";


function emailListHas(list, email) {

    const wanted = String(email || "").trim().toLowerCase();

    return wanted !== "" &&
        Array.isArray(list) &&
        list.some(e => String(e).trim().toLowerCase() === wanted);
}


function roleForEmail(email) {

    if (emailListHas(APP_CONFIG.ALLOWED_EMAILS, email)) {
        return "owner";
    }

    if (emailListHas(APP_CONFIG.FAMILY_EMAILS, email)) {
        return "family";
    }

    return null;
}


function onFamilyHomePage() {

    return window.location.pathname.toLowerCase().endsWith("/family-summary.html");
}


// one place that leaves the page, so a test can watch it
function navigateAway(url) {

    window.location.replace(url);
}


async function checkAuthentication() {

    const {
        data: { session }
    } =
        await supabaseClient.auth.getSession();

    if (!session) {
        return false;
    }

    const role = roleForEmail(session.user.email);

    if (!role) {

        await supabaseClient.auth.signOut();

        alert(
            "You are not authorized to access PWMS."
        );

        window.location.href =
            appUrl("/login.html");

        return false;
    }

    sessionStorage.setItem(
        "pwms_authenticated",
        "true"
    );

    sessionStorage.setItem(
        "pwms_user",
        session.user.email
    );

    sessionStorage.setItem(
        "pwms_role",
        role
    );

    return true;
}


async function requireAuthentication() {

    const authenticated =
        await checkAuthentication();

    if (!authenticated) {

        window.location.href =
            appUrl("/login.html");

        return;
    }

    // A family login belongs on the Family summary page and nowhere else.
    if (
        sessionStorage.getItem("pwms_role") === "family" &&
        !onFamilyHomePage()
    ) {

        navigateAway(
            appUrl(FAMILY_HOME_PAGE)
        );

        // Stop here for good. The page that called this must not carry on loading its own
        // data (or showing errors) while the browser is on its way to the Family summary.
        await new Promise(() => {});
    }
}
