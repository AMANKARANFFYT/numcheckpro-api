# NUMCHECK API

Phone number validation API with **Free** and **Pro** plans.

| | Free | Pro |
|---|---|---|
| Requests / day | 100 | 5,000 |
| Requests / minute | 20 | 120 |
| Bulk size | 5 | 20 |
| Validation, country, line type, formats | yes | yes |
| Carrier, timezone, pattern flags, WhatsApp/Telegram links | no | yes |

A bulk request of N numbers uses N from the daily quota and 1 from the per-minute limit.
Daily quota resets at 00:00 UTC.

## Run on your phone (Termux)

```bash
pkg install nodejs
cd numcheck-api
npm install
npm run genkey -- pro      # prints your key and saves it to keys.json
npm start                  # http://localhost:3000
```

In the app, set API URL `http://localhost:3000` and paste the key.

## Deploy on Vercel

1. Push this folder to GitHub and import it in Vercel.
2. Add env var `API_KEYS` = `nc_yourprokey:pro,nc_yourfreekey:free`
3. Deploy. Your host is the `*.vercel.app` URL.

**Important:** Vercel serverless keeps counters in memory per instance, so daily and per-minute limits are approximate there and can reset on cold starts. For strict limits use Termux/VPS/Render/Railway, or move the counters to Redis (Upstash).

## Endpoints

```bash
curl -H "x-api-key: YOUR_KEY" "https://YOUR-HOST/v1/scan?number=%2B919665391031"
curl -H "x-api-key: YOUR_KEY" "https://YOUR-HOST/v1/scan?number=9665391031&country=IN"

curl -X POST https://YOUR-HOST/v1/bulk \
  -H "x-api-key: YOUR_KEY" -H "Content-Type: application/json" \
  -d '{"numbers":["+919665391031","+14155552671"],"country":"IN"}'

curl -H "x-api-key: YOUR_KEY" https://YOUR-HOST/v1/usage   # does not use quota
```

Errors look like `{"error":{"code":"...","message":"..."}}` with codes `invalid_api_key` (401), `missing_number`, `invalid_country`, `invalid_numbers`, `bulk_limit` (400), `rate_limited`, `quota_exceeded` (429, with `Retry-After`).

## Notes

- Carrier: phone numbers can be ported, so there is no free reliable source. Add prefixes you trust to `data/carriers.json`, otherwise `carrier` is `null`.
- Timezone: countries with several zones (US, CA, AU, BR, MX, ID) return all zones with `approximate: true`.
- Pattern flags: `all_same_digits`, `repeating_tail`, `trailing_zeros`, `repeated_block`, `sequential`, `sequential_run`, `palindrome`.
- Keys are stored hashed in memory and compared by SHA-256. Never put keys in a URL.
- Tests: `npm test`
