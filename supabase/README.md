# Cloud sync setup (Supabase)

Spark syncs chats and the board through **your own** Supabase project. It is
optional - the app works fully offline without it.

1. Create a free project at <https://supabase.com>.
2. In the project, open **SQL Editor**, paste the contents of
   [`schema.sql`](schema.sql) and run it. This creates the `chats` and
   `board_items` tables with row-level security.
3. (Optional) Under **Authentication → Providers**, keep Email enabled. If
   "Confirm email" is on, you will need to confirm your address before signing in.
4. Under **Project Settings → API**, copy the **Project URL** and the
   **anon public key**.
5. In Spark: **⚙ Settings → Cloud sync**, paste both values, enter an email and
   password, then **Sign up** (first time) or **Sign in**.
6. Use **Sync now**, or just let it sync in the background every few minutes.

Notes:

- API keys for your LLM providers are **never** synced - they stay on each device.
- Data is merged per chat / board card by id and `updatedAt` (last write wins),
  with tombstones so deletions propagate instead of resurrecting.
- The anon key is public by design; row-level security keeps each user's rows
  private.
- To enable the opt-in community feedback, also run
  [`community.sql`](community.sql) and turn on the toggle in Settings.
- The web version can sync too: sign in from the Cloud sync section in its
  Settings (it loads the same client from the web server).
