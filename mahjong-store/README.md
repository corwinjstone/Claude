# Selling Mahjong at the Jade Table

The website (`/`), the paid copy of the game (`/play/`) and the $0.99 checkout, on Firebase Hosting at https://cs-mahjong.web.app.

**How a sale works:** Get the game → Stripe's payment page → back to `/play/`, where the server checks with Stripe that it was paid, unlocks that device and shows a play key. The key unlocks up to 10 devices. A full refund made in Stripe switches the key off.

**What is protected:** online tables. The database only opens them to paid sign-ins. Solo play against bots is guarded only by the page itself, and the source is readable while this repository is public, so a determined person could play solo free.

Merging this code changes nothing for players. Selling starts at step 5.

## Launch

Never paste a secret key into a chat, an email or a file in this repository.

### 1. Stripe
1. Create an account at https://stripe.com and stay in **test mode** (sandbox) for now.
2. Add your support email in the public business details, and turn on emailed receipts for successful payments. Players' play keys are on the receipt.
3. Add a **webhook** (event destination) to `https://cs-mahjong.web.app/api/stripe` with the events `checkout.session.completed`, `checkout.session.async_payment_succeeded` and `charge.refunded`.

### 2. Firebase
In the console for `cs-mahjong`, move to the pay-as-you-go **Blaze** plan and set a budget alert. The checkout needs it.

### 3. Put it online, in test mode
Open https://shell.cloud.google.com (a terminal in your browser, nothing to install) and run:

```
git clone https://github.com/corwinjstone/Claude.git && cd Claude/mahjong-store
npm --prefix functions install
npx -y firebase-tools@latest login --no-localhost
npx firebase-tools functions:secrets:set STRIPE_SECRET_KEY        # paste the test secret key (sk_test_…)
npx firebase-tools functions:secrets:set STRIPE_WEBHOOK_SECRET    # paste the webhook's signing secret (whsec_…)
npx firebase-tools deploy --only functions,hosting
```

If it asks for `SITE_URL`, press Enter.

### 4. Try it
Open https://cs-mahjong.web.app/play/?pay=test and buy with Stripe's test card `4242 4242 4242 4242`, any future date, any CVC. Check that:
- the game unlocks and shows a play key, and the key works on a second device
- refunding the payment in Stripe stops the key working

If payment succeeds but unlocking fails, give the function's service account the role **Firebase Authentication Admin** in Google Cloud's IAM page.

### 5. Start selling
1. In Stripe, finish activating the account, switch to live mode, and make the webhook again there.
2. Repeat the two `functions:secrets:set` commands with the live values.
3. Set `on: true` in `mahjong/pay-config.js`, merge it, then in Cloud Shell:

```
git pull && npx firebase-tools deploy
```

This last one also publishes `firestore.rules`, which closes online tables to anyone who hasn't paid. From then on the old github.io address sends everyone to the new site.

**Family who already play:** make a 100%-off promotion code in Stripe. They use it at checkout and pay nothing.

### 6. Optional: publish on every merge
In Firebase, **Project settings → Service accounts**, generate a private key, and save the file's contents as a GitHub Actions secret named `FIREBASE_SERVICE_ACCOUNT`. Site and game changes then go live when merged. Changes to `functions/` or `firestore.rules` still need `firebase-tools deploy`.

## Tests
`node --test test/*.test.js`
