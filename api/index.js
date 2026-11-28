const { MongoClient } = require("mongodb");

const PEOPLE = ["Abubakar", "Abdurrahman"];
const TRAY = 30;
const MODE = process.env.COMPANY_ADD_MODE === "sale" ? "sale" : "profit";

// ---------- DB (connection reused between serverless calls) ----------
let cached = global._eggClient;
async function db() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is not set");
  if (!cached) cached = global._eggClient = new MongoClient(process.env.MONGODB_URI).connect();
  const client = await cached;
  return client.db(process.env.MONGODB_DB || "eggledger");
}

// ---------- helpers ----------
const round2 = (n) => Math.round(n * 100) / 100;

// "7t+3" -> 213 eggs  (t = tray of 30, plain number = eggs)
function parseEggs(str) {
  const s = String(str ?? "").replace(/\s/g, "").toLowerCase();
  if (!s) throw new Error("Quantity is required");
  let total = 0;
  for (const tok of s.split("+")) {
    let m;
    if ((m = tok.match(/^(\d+(?:\.\d+)?)t$/))) total += Number(m[1]) * TRAY;
    else if ((m = tok.match(/^(\d+)(?:eggs?)?$/))) total += Number(m[1]);
    else throw new Error(`Can't read "${tok}". Use formats like 3t, 45, or 7t+3`);
  }
  if (!Number.isInteger(total) || total <= 0) throw new Error("Quantity must be a whole number of eggs above 0");
  return total;
}
const num = (v, name) => {
  const n = Number(v);
  if (!isFinite(n)) throw new Error(`${name} must be a number`);
  return n;
};
const person = (p) => {
  if (!PEOPLE.includes(p)) throw new Error("Choose a valid person");
  return p;
};

const SEED = {
  _id: "main",
  eggs: 7 * TRAY + 3,
  trays: 16,
  company: 1614.2,
  tripsIn: { Abubakar: 4, Abdurrahman: 2 },
  delivered: {
    Abubakar: "45+10t+15+2t+15+10+5t+3t+3t+3t".split("+"),
    Abdurrahman: "45+15+2t+15+5t".split("+"),
  },
  bikes: { Abubakar: 4, Abdurrahman: 0 },
  marketing: { Abdurrahman: 6, Abubakar: 18 },
  investment: { Abubakar: 2980, Abdurrahman: 250 },
};

async function getState(d) {
  let s = await d.collection("state").findOne({ _id: "main" });
  if (!s) {
    await d.collection("state").updateOne({ _id: "main" }, { $setOnInsert: SEED }, { upsert: true });
    s = await d.collection("state").findOne({ _id: "main" });
  }
  const loans = await d.collection("loans").find({ pending: { $gt: 0 } }).sort({ lender: 1 }).toArray();
  const log = await d.collection("log").find().sort({ at: -1 }).limit(30).toArray();
  return {
    people: PEOPLE,
    mode: MODE,
    state: { ...s, company: round2(s.company) },
    loans: loans.map((l) => ({ lender: l.lender, pending: round2(l.pending) })),
    log,
  };
}

// ---------- actions ----------
const actions = {
  async delivery(d, b) {
    const eggs = parseEggs(b.qty);
    const who = person(b.person);
    const bike = person(b.bike);
    const soldAt = num(b.soldAt, "Sold at");
    const ppe = b.profitPerEgg === "" || b.profitPerEgg == null ? 0.1 : num(b.profitPerEgg, "Profit per egg");
    const profit = round2(eggs * ppe);
    const add = MODE === "sale" ? soldAt : profit;
    const res = await d.collection("state").updateOne(
      { _id: "main", eggs: { $gte: eggs } },
      {
        $inc: { eggs: -eggs, company: add, [`bikes.${bike}`]: 1 },
        $push: { [`delivered.${who}`]: String(b.qty).replace(/\s/g, "") },
      }
    );
    if (!res.matchedCount) throw new Error("Not enough eggs in stock for this delivery");
    return { type: "delivery", customer: b.customer || "", qty: b.qty, eggs, person: who, bike, soldAt, profit, companyAdded: add };
  },

  async marketing(d, b) {
    const bike = person(b.bike);
    const shops = Math.floor(num(b.shops, "No. of shops"));
    if (shops < 1) throw new Error("Shops must be at least 1");
    await d.collection("state").updateOne({ _id: "main" }, { $inc: { [`marketing.${bike}`]: shops } });
    return { type: "marketing", bike, shops, area: b.area || "" };
  },

  async investment(d, b) {
    const name = person(b.name);
    const amount = num(b.amount, "Amount");
    if (amount <= 0) throw new Error("Amount must be above 0");
    await d.collection("state").updateOne({ _id: "main" }, { $inc: { [`investment.${name}`]: amount, company: amount } });
    return { type: "investment", name, amount };
  },

  async loan(d, b) {
    const lender = String(b.lender || "").trim();
    if (!lender) throw new Error("Lender name is required");
    const paid = num(b.paid, "Amount paid");
    if (paid <= 0) throw new Error("Amount paid must be above 0");
    const loans = d.collection("loans");
    const existing = await loans.findOne({ lender });
    let pending;
    if (b.pending !== "" && b.pending != null) pending = num(b.pending, "Amount pending");
    else if (existing) pending = Math.max(0, round2(existing.pending - paid));
    else throw new Error("New lender: enter the amount still pending");
    await loans.updateOne({ lender }, { $set: { pending } }, { upsert: true });
    await d.collection("state").updateOne({ _id: "main" }, { $inc: { company: -paid } });
    return { type: "loan", lender, paid, pending };
  },

  async stockin(d, b) {
    const eggs = parseEggs(b.qty);
    const who = person(b.person);
    await d.collection("state").updateOne({ _id: "main" }, { $inc: { eggs, [`tripsIn.${who}`]: 1 } });
    return { type: "stockin", person: who, qty: b.qty, eggs };
  },

  // manual correction of any number
  async adjust(d, b) {
    const field = String(b.field || "");
    const allowed = ["trays", "company", "eggs"];
    ["tripsIn", "bikes", "marketing", "investment"].forEach((g) => PEOPLE.forEach((p) => allowed.push(`${g}.${p}`)));
    if (!allowed.includes(field)) throw new Error("Unknown field");
    const value = field === "eggs" ? parseEggs(b.value) : num(b.value, "Value");
    await d.collection("state").updateOne({ _id: "main" }, { $set: { [field]: value } });
    return { type: "adjust", field, value };
  },
};

// ---------- handler ----------
module.exports = async (req, res) => {
  try {
    const pw = process.env.APP_PASSWORD;
    if (pw && req.headers["x-password"] !== pw) return res.status(401).json({ error: "Wrong password" });
    const d = await db();
    if (req.method === "POST") {
      const b = req.body || {};
      if (!actions[b.action]) return res.status(400).json({ error: "Unknown action" });
      await getState(d); // make sure seed exists
      const entry = await actions[b.action](d, b);
      await d.collection("log").insertOne({ ...entry, at: new Date() });
    }
    return res.status(200).json(await getState(d));
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
};
