// The app's whole route tree, for renderRouter: every layout and screen under app/, by its path.
import RootLayout from "../app/_layout";
import Comments from "../app/comments";
import Contents from "../app/contents";
import TabsLayout from "../app/(tabs)/_layout";
import LibraryStack from "../app/(tabs)/(library)/_layout";
import Library from "../app/(tabs)/(library)/index";
import LibraryScan from "../app/(tabs)/(library)/scan";
import LibraryAdd from "../app/(tabs)/(library)/add";
import LibraryAddAddress from "../app/(tabs)/(library)/add-address";
import LibraryPair from "../app/(tabs)/(library)/pair";
import LibraryPairOpen from "../app/(tabs)/(library)/pair-open";
import OpenLink from "../app/(tabs)/(library)/open-link";
import SearchStack from "../app/(tabs)/search/_layout";
import Search from "../app/(tabs)/search/index";
import SearchDocument from "../app/(tabs)/search/s/[serverId]/doc/[...path]";
import ServersStack from "../app/(tabs)/servers/_layout";
import Servers from "../app/(tabs)/servers/index";
import AddServer from "../app/(tabs)/servers/add";
import AddByAddress from "../app/(tabs)/servers/add-address";
import ScanServer from "../app/(tabs)/servers/scan";
import PairAtComputer from "../app/(tabs)/servers/pair";
import PairOpen from "../app/(tabs)/servers/pair-open";
import ServerDetails from "../app/(tabs)/servers/[serverId]";
import Folder from "../app/(tabs)/(library)/s/[serverId]/browse/[...path]";
import LibraryDocument from "../app/(tabs)/(library)/s/[serverId]/doc/[...path]";
import SettingsStack from "../app/(tabs)/settings/_layout";
import Settings from "../app/(tabs)/settings/index";
import About from "../app/(tabs)/settings/about";
import TailscaleSettings from "../app/(tabs)/settings/tailscale";
import TablesSettings from "../app/(tabs)/settings/tables";
import Diagram from "../app/diagram";

export const APP_ROUTES = {
	_layout: RootLayout,
	comments: Comments,
	contents: Contents,
	"(tabs)/_layout": TabsLayout,
	"(tabs)/(library)/_layout": LibraryStack,
	"(tabs)/(library)/index": Library,
	"(tabs)/(library)/scan": LibraryScan,
	"(tabs)/(library)/add": LibraryAdd,
	"(tabs)/(library)/add-address": LibraryAddAddress,
	"(tabs)/(library)/pair": LibraryPair,
	"(tabs)/(library)/pair-open": LibraryPairOpen,
	"(tabs)/(library)/open-link": OpenLink,
	"(tabs)/search/_layout": SearchStack,
	"(tabs)/search/index": Search,
	"(tabs)/search/s/[serverId]/doc/[...path]": SearchDocument,
	"(tabs)/servers/_layout": ServersStack,
	"(tabs)/servers/index": Servers,
	"(tabs)/servers/add": AddServer,
	"(tabs)/servers/add-address": AddByAddress,
	"(tabs)/servers/scan": ScanServer,
	"(tabs)/servers/pair": PairAtComputer,
	"(tabs)/servers/pair-open": PairOpen,
	"(tabs)/servers/[serverId]": ServerDetails,
	"(tabs)/(library)/s/[serverId]/browse/[...path]": Folder,
	"(tabs)/(library)/s/[serverId]/doc/[...path]": LibraryDocument,
	"(tabs)/settings/_layout": SettingsStack,
	"(tabs)/settings/index": Settings,
	"(tabs)/settings/about": About,
	"(tabs)/settings/tailscale": TailscaleSettings,
	"(tabs)/settings/tables": TablesSettings,
	diagram: Diagram,
};
