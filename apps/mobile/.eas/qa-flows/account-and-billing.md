Check Account settings, Appearance switching, Clerk Billing, and native-to-web SSO.

1. Sign in using `qa+clerk_test@example.com` and verification code `424242` (see App facts), then tap the "Account" tab. Save a screenshot.
2. Under "Appearance", tap "Dark" and verify the UI updates cleanly. Save a screenshot. Then tap "Light" and verify it updates back cleanly. Save a screenshot.
3. Under "SUBSCRIPTION", tap "Upgrade to Pro" (or "Manage subscription" if Pro is already active). Wait for the "Language Tutor Pro" screen to open. Save a screenshot.
4. Confirm the "Language Tutor Pro" title, feature checklist, "Upgrade on the web" (or "Manage on the web") button, and "Refresh subscription status" button are visible with no errors. Save a screenshot.
5. Tap the web upgrade/manage button. Confirm the browser opens the web billing page signed in to the same Clerk account, with the pricing table visible and no "Sign in to view pricing" prompt. Confirm the page offers "Return to mobile app" and return to the app without selecting a plan.

Out of scope for this lane: do not select a plan or purchase a subscription, do not edit the profile name, do not sign out, and do not delete the account.

Pass condition: Appearance switches cleanly, the billing screen displays its expected elements, and Clerk opens the web billing page in the same signed-in account.
