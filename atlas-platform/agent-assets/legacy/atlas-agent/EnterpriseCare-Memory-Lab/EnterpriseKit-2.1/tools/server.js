import { makeServer } from "../src/api.js";
import { store } from "../optimizer/store.js";
const { aliases, revision } = store("state", "DEMO").current().active;
const server = makeServer({
  finance: process.env.ATLAS_FINANCE,
  east: process.env.ATLAS_EAST,
  aliases,
  audit: (e) => console.log(JSON.stringify(e)),
});
server.listen(8032, "127.0.0.1", () =>
  console.log("仅本机合成演示 POST http://127.0.0.1:8032/v1/billing", revision),
);
