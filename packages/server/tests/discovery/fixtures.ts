import type { Advert } from "../../src/discovery/advert.js";

export const ID = "7f0c2c1e-9d3b-4c1a-8e52-0b6f6f1d2a90";

export function advert(overrides: Partial<Advert> = {}): Advert {
	return {
		instanceName: "box",
		hostname: "mdxserve-7f0c2c1e",
		port: 4040,
		txt: { v: "1", id: ID, lan: "http://mdxserve-7f0c2c1e.local:4040" },
		addresses: ["192.168.1.10"],
		...overrides,
	};
}
