# Egg Ledger

Small phone-friendly app for stock, deliveries, marketing, investments and loans.
Hosted free on Vercel, data in MongoDB Atlas (free M0 cluster).

## Setup (about 10 minutes)

1. **MongoDB Atlas** (mongodb.com/atlas) → create a free M0 cluster.
   - Database Access: add a user with a password.
   - Network Access: add `0.0.0.0/0` (Vercel uses changing IPs).
   - Connect → Drivers → copy the connection string.
2. **GitHub**: push this folder to a new repository.
3. **Vercel** (vercel.com) → Add New Project → import the repo. Leave build settings empty. Add environment variables:
   - `MONGODB_URI` = your connection string (put your password in it)
   - `APP_PASSWORD` = a password you choose
   - `COMPANY_ADD_MODE` = `profit` or `sale` (see below)
4. Deploy. Open the link on your phone and add it to your home screen.

The first time the app opens it creates your starting data (stock 7t+3, company amount 1614.2, etc.).

## Company amount on delivery

- `profit` (default): delivery adds only the profit (eggs × profit per egg). Gani Food: 90 eggs × 0.1 = 9.
- `sale`: delivery adds the full "Sold at" amount (513).

Change the variable in Vercel and redeploy to switch.

## Quantity format

`3t` = 3 trays (30 eggs each), `45` = 45 eggs, `7t+3` = 7 trays and 3 eggs.
