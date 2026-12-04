import { router } from "./trpc.js";
import { listingController } from "../listing/controller.js";
import { searchController } from "../search/controller.js";
import { trashController } from "../trash/controller.js";
import { validationController } from "../validation/controller.js";
import { docsController } from "../docs/controller.js";
import { componentsController } from "../components/controller.js";
import { rootsController } from "../roots/controller.js";
import { commentsController } from "../comments/controller.js";
import { serverInfoController } from "../server-info/controller.js";
import { authController } from "../auth/controller.js";
import { openRequestController } from "../open-request/controller.js";
import { apiSpecsController } from "../api-specs/controller.js";

import { diagramsController } from "../diagrams/controller.js";

export const appRouter = router({
	...listingController,
	...diagramsController,
	...searchController,
	...trashController,
	...validationController,
	...docsController,
	...commentsController,
	...componentsController,
	...rootsController,
	...serverInfoController,
	...authController,
	...openRequestController,
	...apiSpecsController,
});

export type AppRouter = typeof appRouter;
