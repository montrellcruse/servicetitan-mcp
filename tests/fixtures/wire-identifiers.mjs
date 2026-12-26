import axios from "axios";

axios.defaults.adapter = async config => {
  const url = new URL(config.url, config.baseURL);
  const ok = data => ({ status: 200, statusText: "OK", config, headers: {}, data });
  if (url.hostname === "auth-integration.servicetitan.io" && url.pathname === "/connect/token" && config.method === "post") {
    return ok({ access_token: "fixture", expires_in: 900 });
  }
  if (url.hostname === "api-integration.servicetitan.io" && config.method === "get") {
    if (url.pathname === "/crm/v2/tenant/42/export/customers" && config.params.from === "cursor-1") {
      return ok(`{"data":[{"id":9007199254740992,"name":"${"x".repeat(1800)}"},{"id":9007199254740993}],"hasMore":true,"continueFrom":"cursor-2"}`);
    }
    if (url.pathname === "/crm/v2/tenant/42/customers" && config.params.ids === "9007199254740993") {
      return ok('{"data":[{"id":9007199254740993,"balance":25.5}],"hasMore":false}');
    }
  }
  throw new Error("Unexpected fixture request");
};
