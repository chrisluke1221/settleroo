# Settleroo beta · Test on the live site

Use [settleroo.netlify.app](https://settleroo.netlify.app/). Close any older tab with “phase1” or “check” in its address. The public demo and the invitation-only workspace are separate. The demo resets when you leave. The beta saves reviewed entries.

Use fictional names, sample bills and the example PayID. Do not pay, forward real bills, share invitations or send resident links to tenants. The original dashboard is still live. Keep test entries out of it.

## 1 · Check the homepage and existing app

1. In a signed-out window, open both [the domain](https://settleroo.netlify.app) and [the domain with a slash](https://settleroo.netlify.app/). Both should say **Split shared bills, down to the day.** If an old tab is still showing the previous version, reload it once.
2. In the Harbour House example, change Sam’s stay from 15 to 30 days. Alex and Sam should change from $130 and $80 to $105 each. Select **15 days** to reset.
3. Select **Watch the tour**. Pause and select the payment example. After a $100 receipt it should show $30 still due. Pricing shows the proposed plans, and the FAQ explains access and privacy.
4. Open [the old homepage shortcut](https://settleroo.netlify.app/classic). Check it returns to the new page. On a phone use the menu for navigation.

### Verify access to your existing records

1. Select **Existing dashboard** from the homepage. Sign in there with the method you normally use. The beta and dashboard have separate browser sessions.
2. Check your familiar properties and bills are present. Leave them unchanged. Return to [the homepage](https://settleroo.netlify.app/). The signed-out homepage should show the example calculator. If already signed in to the beta, your workspace may open instead.
3. If you see the older dashboard when you were expecting the beta, check the address. The original dashboard is at [/dashboard](https://settleroo.netlify.app/dashboard). The new beta starts at [/](https://settleroo.netlify.app/).

## 2 · Run the guided demo without signing in

1. Choose **Try the demo → Try the three-home demo**. Harbour House is missing gas.
2. Select **Simulate gas arrival**, then **Try a duplicate**. Expect one $60 gas bill and a duplicate warning.
3. Choose **Check electricity**. Try **Total balance $120**. It includes $30 from an earlier period. Choose **Current charges $90 → Review the split**.
4. With Sam at 15 days, Alex owes $130 and Sam owes $80. Try 30 days to see $105 each, then return to 15 days.
5. Choose **Preview statements**, check both, tick the confirmation and select **Simulate 2 emails**. No email leaves the app.
6. Choose **Open Alex Kim → Open tenant bill → Report transfer**. The balance stays at $130 while the manager checks.
7. Choose **Manager view**, enter **100**, select **Confirm receipt → See demo results**. Expect Alex $30, Sam $80 and $110 remaining.

## 3 · Test a saved workspace with a real login

1. Open [the live homepage](https://settleroo.netlify.app/) in your usual browser. Choose **Sign in** on the homepage. Use **Continue with Google** if that is your usual method, or use an existing email and password. **Create account** creates a login in the same directory as the original app. If a confirmation is required, open the email link in the same browser.
2. The first time you reach **Activate your workspace**, paste the first code from the private invitation file and select **Activate workspace**. Keep the second code for a separate manager test. The codes expire on 5 January 2027 at 2.22 pm Melbourne time. Never enter them on an older preview domain.
3. Name the workspace “Test homes”, accept the fictional-data conditions and choose **Create free workspace**. A new beta workspace starts empty. This does not import or erase live properties.
4. Select **Add first home → Use Bay House, Alex and Sam**. Keep the example move dates, names and PayID. Enter 5 for **Days before supplier payment**. Choose **Save home**. **Edit household** lets you change the display name, residents, PayID and lead time.
5. Select **Try three sample bills**, verify the figures and choose **Add 3 bills → Review combined statements**. Check that the deadline is five days before the earliest supplier payment and that the shares are $130 and $80. You can change the deadline for this statement.
6. Select Alex, review the bill types, suppliers, periods and amounts. Tick the confirmation and choose **Create 2 statements**. Open **Preview email**. Each resident gets one combined statement. Email delivery is simulated.
7. Choose **Create private link → Open as resident → Accept and view statement**. For a separate resident test, copy the link before accepting and open it in a different browser profile you control. The first signed-in account to accept claims that statement for the remaining life of the seven-day link. A resident does not need a manager code.
8. Verify Alex sees the three charges and no other resident’s statement. Choose **Report test transfer**. Return to the manager workspace, refresh if using two browsers and open the reported transfer. Enter **100** under **New amount received**, tick the receipt confirmation and choose **Confirm receipt**. Alex should have $30 remaining.
9. Choose **Sign out of beta**. Sign in again the same way. Bay House and the $110 total should remain. No new code should be required.

## 4 · Check the exceptions

- **Wrong account** — In a separate browser profile, use another login that you control. Before activation it should see no manager records. Reusing the first invitation should fail. Use the second invitation to verify an empty, independent workspace.
- **Revocation** — Save the resident link privately. Choose **Revoke link** as manager and reopen the old link. Access should fail.
- **PDF import** — Choose **Add bill → Import a file**. Download **Sample PDF** and select it for import. Expect Alinta Energy and $96.80. Review rather than saving a duplicate period. Try **Credit example** and check that a balance is never silently treated as a new charge.
- **Pricing** — In **Account**, move the slider from two homes to three. Expect Free, then A$9.90 per month total. No subscription starts.
- **Recovery** — Only use a disposable email/password login that you control. Choose **Forgot password?**, request the link and open it in the same browser. Changing the password also changes the shared login for the original app. Skip this test for your real account.
- **Optional cleanup** — Export the disposable workspace in **Account** first. Only if you want to erase it, open **Delete beta workspace**, type DELETE and confirm. This permanently clears beta data for that manager. It keeps the shared login and original dashboard data.

If sign-in fails, stop before retrying invitations. Note the screen title and exact error text, the time and whether you used Google or email. Keep passwords, invitation codes, private statement links, personal information and sign-in URLs out of screenshots.
