// The pages are served with a strict content security policy: no `eval`, no `new Function`.
// The schema library probes for `new Function` when the first object schema is built, which the
// browser reports as a violation. Turning its code generation off skips the probe. This module
// must be the first import of whatever builds schemas in the browser: today the demonstration alone.
import { config } from "zod/v4/core";

config({ jitless: true });
