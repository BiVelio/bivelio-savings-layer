// UnTwice by BiVelio: created once, when this module loads, and reused by every
// request. The exact cache lives in this instance, so do not create one per request.
import { createAgent } from "langchain";
import { savingsAgentMiddleware } from "@bivelio/savings-layer/langchain";

// Several users? Say whose request each one is, or they all share one cache. The layer keeps
// out of it the questions that look personal, but it goes by their words and can miss some:
//   savingsAgentMiddleware({ ..., context: (request) => ({ tenantId, sessionId }) })
export const savings = savingsAgentMiddleware({
  // OPEN CORE: no license needed. With no BiVelio keys set, the layer runs free and sends nothing
  // to BiVelio. UnTwice Cloud (optional): BIVELIO_SERVICE_KEY sends usage to your dashboard, and on
  // the free Measure plan that is the only key you set. A paid plan also sets BIVELIO_LICENSE_KEY,
  // and its license renews itself. A key only adds the cloud: the free Measure
  // license applies exactly the same levers as no key (with a paid license, the SDK only trims superseded
  // tool results inside a tool loop on Anthropic). A license key that IS set but invalid still fails
  // closed, and with a license key the layer needs savings.bivelio.com: 72 hours with no answer from it
  // and every call fails with LicenseError until it answers or you unset the key. With only
  // BIVELIO_SERVICE_KEY, or no key, there is no such dependency.
  licenseKey: process.env.BIVELIO_LICENSE_KEY || undefined,
  licenseServerUrl: "https://savings.bivelio.com",
  serviceAccountKey: process.env.BIVELIO_SERVICE_KEY || undefined,
});

// Add `savings` LAST to the middleware of each agent you already have; this one shows where.
export const agent = createAgent({ model: "openai:gpt-4o-mini", tools: [], middleware: [savings] });
