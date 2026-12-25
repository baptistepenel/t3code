// Fork only. Imported by main.ts for its effect, so the official file carries a single extra line.
import { registerCustomBrowserAccounts } from "./browserAccounts.ts";
import { registerCustomUpdate } from "./customUpdate.ts";

registerCustomUpdate();
registerCustomBrowserAccounts();
