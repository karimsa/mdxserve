import { serverInfoSchema } from "@mdxserve/shared/server-info";
import { openProcedure } from "../api/trpc.js";

const getServerInfo = openProcedure(
	"Returns this server's id, name, version, permissions mode, auth mode, mermaid version, document tree schema version and the tailnet addresses `tailscale serve` publishes it under. Never a mounted folder's name or path. Used by the app to identify a server and to check that an address still reaches the same one, and by the CLI to learn whether it must sign its requests.",
	"It is the discovery handshake: a client must learn whether a server needs pairing before it holds a credential, and the answer names no folder, document or device.",
)
	.output(serverInfoSchema)
	.query(({ ctx }) => ctx.serverInfo.info().info);

export const serverInfoController = { getServerInfo };
