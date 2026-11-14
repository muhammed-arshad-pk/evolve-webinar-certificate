// ===== Site configuration =====
// Fill these in from Supabase: Project Settings -> API.
// The anon key is safe to publish: the database rules (supabase/schema.sql) decide what it can do.
window.SITE_CONFIG = {
  supabaseUrl: 'https://zwuxghguggwghvyuqhcw.supabase.co',
  supabaseAnonKey: 'sb_publishable_ZT7PbrT0GLN_1-gZ5ug_gw_jKL_4q8j', // publishable key (safe to publish)

  // Used until Supabase is set up, or if the settings can't be loaded.
  defaults: {
    topic: 'Emotional Intelligence at Work:\nTransforming Emotions into Safety Excellence',
    webinarDate: '2026-10-10',
  },
};
