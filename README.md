# Me & Me — private chat

A small two-person chat room protected by one shared password. It supports live text messages and photo sharing.

## Run locally

Requires Node.js 20 or newer.

```bash
npm install
CHAT_PASSWORD="choose-a-long-private-password" SESSION_SECRET="$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")" npm start
```

Open http://localhost:3000 in a browser. To test with two people on the same Wi-Fi, use your computer's local network IP and allow port 3000 through its firewall.

## Publish online (Render)

1. Create a private GitHub repository and upload the contents of this folder.
2. Sign in to Render and choose **New + → Blueprint**. Connect that repository; Render reads `render.yaml`.
3. In the service's Environment settings, set `CHAT_PASSWORD` to a strong shared password (at least 8 characters). Do not put it in the code or share it publicly.
4. Deploy. Render will provide a public HTTPS address. Share that address and the password only with the other person.
5. Keep the persistent disk attached. It stores chat history, sessions and uploaded photos.

The included Render configuration uses a paid Starter service and a 1 GB persistent disk; hosting charges may apply. Check current Render pricing before deploying.

## Important privacy notes

- Both people use the same room password. Anyone who gets the password and link can enter.
- This app uses HTTPS when deployed on Render, password-protected sessions, and server-side storage. It is **not end-to-end encrypted**: the server operator/host can technically access stored messages and uploaded images.
- Use a unique password; do not reuse an email, banking, or social-media password.
- Photos are limited to 8 MB each (JPG, PNG, WEBP, GIF). Text is limited to 2,000 characters.
- Messages are retained until the database is deleted. Back up `/var/data` if you want to keep the history.
- For a genuinely sensitive conversation, use a well-established end-to-end encrypted messenger instead.
