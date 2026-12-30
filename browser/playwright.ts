// Playwright, as far as this plugin uses it: which package is fetched, and its types, written by hand. The package is no
// dependency of the bundle and comes with the person's Install press (install.ts), so nothing here may import it by name.

/** Where a package comes from, and the hash its file must have before anything of it is unpacked. */
export type Source = { version: string; url: string; integrity: string };

/** The one Playwright this plugin runs. Its version chooses the matching Chromium. */
export const PLAYWRIGHT: Source = {
	version: "1.66.1",
	url: "https://registry.npmjs.org/playwright-core/-/playwright-core-1.66.1.tgz",
	integrity: "sha512-lP5efAl+gYWinAxY57w9Nmrx84KG5xTxwNkMp+wygEFVXHLLjSIoVqRqW0DgJlLcTdr4qOKjyiyMb3tLHxJBAg==",
};

type Size = { width: number; height: number };
type Button = "left" | "middle" | "right";
/** `signal` ends an action under way, as a takeover does with an agent's. */
type Ending = { signal?: AbortSignal; timeout?: number };
type Navigation = Ending & { waitUntil?: "load" | "domcontentloaded" | "networkidle" | "commit" };
/** Who listens, by the event's name. */
type Events<Map> = {
	on<Name extends keyof Map>(event: Name, listener: (value: Map[Name]) => void): unknown;
	once<Name extends keyof Map>(event: Name, listener: (value: Map[Name]) => void): unknown;
	off<Name extends keyof Map>(event: Name, listener: (value: Map[Name]) => void): unknown;
	waitForEvent<Name extends keyof Map>(event: Name, options?: Ending): Promise<Map[Name]>;
};

export type LaunchOptions = {
	channel?: string;
	chromiumSandbox?: boolean;
	headless?: boolean;
	viewport?: Size | null;
	args?: string[];
};

export type BrowserType = {
	/** Where this Playwright's own browser is, or would be. */
	executablePath(): string;
	launchPersistentContext(profile: string, options?: LaunchOptions): Promise<BrowserContext>;
};

export type BrowserContext = Events<{ close: BrowserContext; page: Page }> & {
	pages(): Page[];
	newPage(): Promise<Page>;
	newCDPSession(page: Page): Promise<CDPSession>;
	setDefaultTimeout(ms: number): void;
	setDefaultNavigationTimeout(ms: number): void;
	close(): Promise<void>;
};

export type Page = Events<{
	close: Page;
	crash: Page;
	/** Any frame of the page has another address. */
	framenavigated: Frame;
	popup: Page;
	request: Request;
	requestfailed: Request;
	response: Response;
	console: ConsoleMessage;
	pageerror: Error;
	download: Download;
}> & {
	readonly keyboard: { type(text: string): Promise<void>; press(key: string): Promise<void> };
	readonly mouse: {
		move(x: number, y: number): Promise<void>;
		down(options?: { button?: Button }): Promise<void>;
		up(options?: { button?: Button }): Promise<void>;
		click(x: number, y: number, options?: { button?: Button }): Promise<void>;
		wheel(dx: number, dy: number): Promise<void>;
	};
	url(): string;
	mainFrame(): Frame;
	title(): Promise<string>;
	context(): BrowserContext;
	isClosed(): boolean;
	viewportSize(): Size | null;
	setViewportSize(size: Size): Promise<void>;
	goto(url: string, options?: Navigation): Promise<Response | null>;
	goBack(options?: Navigation): Promise<Response | null>;
	goForward(options?: Navigation): Promise<Response | null>;
	reload(options?: Navigation): Promise<Response | null>;
	/** Runs in the page: a script as text, or a function with one argument that can be copied there. */
	evaluate(script: string): Promise<unknown>;
	evaluate<Result>(run: () => Result): Promise<Awaited<Result>>;
	evaluate<Result, Argument>(run: (argument: Argument) => Result, argument: Argument): Promise<Awaited<Result>>;
	locator(selector: string): Locator;
	ariaSnapshot(options?: Ending): Promise<string>;
	screenshot(options?: Ending & { type?: "jpeg" | "png"; quality?: number }): Promise<Buffer>;
	close(): Promise<void>;
};

export type Locator = {
	click(options?: Ending): Promise<void>;
	fill(text: string, options?: Ending): Promise<void>;
	setInputFiles(path: string, options?: Ending): Promise<void>;
	textContent(options?: Ending): Promise<string | null>;
};

export type Frame = { url(): string };

export type Request = {
	/** Whether it brings a frame to another address. */
	isNavigationRequest(): boolean;
	frame(): Frame;
	method(): string;
	url(): string;
	resourceType(): string;
	failure(): { errorText: string } | null;
};

export type Response = { status(): number; url(): string; request(): Request };
export type ConsoleMessage = { type(): string; text(): string };
export type Download = { createReadStream(): Promise<NodeJS.ReadableStream>; suggestedFilename(): string };

/** A frame of the page as Chromium pushes it: JPEG as base64. */
export type ScreencastFrame = {
	data: string;
	sessionId: number;
	metadata: { deviceWidth: number; deviceHeight: number; scrollOffsetX: number; scrollOffsetY: number };
};

export type CDPSession = {
	on(event: "Page.screencastFrame", listener: (frame: ScreencastFrame) => void): unknown;
	send(method: "Page.getLayoutMetrics"): Promise<{ cssVisualViewport: { pageX: number; pageY: number } }>;
	send(method: "Page.captureScreenshot", params?: object): Promise<{ data: string }>;
	send(method: "Page.getFrameTree"): Promise<{ frameTree: { frame: { unreachableUrl?: string } } }>;
	send(method: string, params?: object): Promise<unknown>;
	detach(): Promise<void>;
};
