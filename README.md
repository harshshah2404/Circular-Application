This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

## Authentication and access roles

Configure these server environment variables before starting the application:

- `AUTH_SECRET`: a strong random secret for Auth.js sessions.
- `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`: OAuth client credentials for the Google provider. Add the deployment callback URL `https://<host>/api/auth/callback/google` to the Google OAuth client.
- `GOOGLE_CLIENT_EMAIL` and `GOOGLE_PRIVATE_KEY`: a service account with access to the configured spreadsheet.
- `GOOGLE_SHEET_ID`: the spreadsheet ID for non-UAT environments. UAT uses `GOOGLE_SHEET_ID_UAT`.

Do not add OAuth or service-account credentials to source control or expose them through `NEXT_PUBLIC_` variables. Google sign-in accepts verified Google email addresses; the server resolves each role from `Access_Control` and does not trust a role from the browser. `Admin` can manage access at `/access-control`; `Management` and `Admin` can use the existing management workflows, and `Floor` users have sensitive rates masked in supported data.

The `Access_Control` cache is invalidated after role changes. If an account is not listed, it receives the Access Denied view. For a new sheet, add the `Email` and `Role` header row and seed the first Admin account manually; the application then prevents removing the last Admin.

### Netlify UAT setup

Netlify environment variables replace `.env.local` for deployed builds; configure these as server-only variables in the UAT site's environment settings:

- `APP_ENVIRONMENT=uat` selects UAT behavior and the `GOOGLE_SHEET_ID_UAT` spreadsheet ID. Use the ID from the Google Sheets URL for `Order_Inventory_Tracker_Connect_UAT_HS`, not its display name.
- `AUTH_ENABLE_UAT_LOGIN=true` and `AUTH_UAT_EMAIL` enable the UAT test login form. `AUTH_UAT_PASSWORD` is checked only when signing in; configure it as a secret with Netlify **Functions/Runtime** scope, not **Builds** scope, so it is not embedded in build artifacts. Never put it in source control; use a strong, unique password.
- Set `AUTH_SECRET`, `GOOGLE_CLIENT_EMAIL`, and `GOOGLE_PRIVATE_KEY` as usual, and grant the service account access to the UAT spreadsheet.

The UAT spreadsheet must contain an `Access_Control` tab with email and role columns in A:B and a header row in row 1. Add the UAT test email there with the minimum role it needs; successful sign-in alone does not grant application access. The Google sign-in button remains available when Google OAuth variables are configured.

### Local development sign-in without Google

For local development only, set `AUTH_ENABLE_DEV_LOGIN=true`, `AUTH_DEV_EMAIL`, and `AUTH_DEV_PASSWORD` in `.env.local`. This enables a single fixed test identity and is only registered when `NODE_ENV` is `development`; never enable this mode or deploy it to production. Add the configured dev email to `Access_Control` with the role you want to test, then restart `npm run dev`. The normal `AUTH_SECRET` is still required. Turn the option off or remove the dev variables when Google OAuth is ready.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
