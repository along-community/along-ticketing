
// ALONG TICKETING - DATABASE CONNECTION

const SUPABASE_URL = "https://lwqnxmvuxguycdscneuy.supabase.co/rest/v1/";

const SUPABASE_KEY = "sb_publishable_mfWeMXMSyQOzvPH4nGBa7w_joTryT5O";

const supabaseClient = window.supabase.createClient(
    SUPABASE_URL,
    SUPABASE_KEY
);
