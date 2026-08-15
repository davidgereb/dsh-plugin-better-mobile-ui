window.__ModuleLoader__.load({
	id: "dsh-plugin-better-mobile-ui",
	factory: (require) => {
// ==== dsh better-mobile-ui — client bundle factory body ====
// Single source of truth for the browser half. scripts/build-client.js wraps
// this body into the dsh client-bundle format and writes lib/client.js.
//
// What this plugin does (mobile viewport only, default <= 768px):
//   1. Sidebar: the sidebar grid track is forced to 0 and the sidebar column
//      becomes an off-canvas drawer. A horizontal swipe to the right anywhere
//      on the conversation (mid-screen — Android owns the screen edges)
//      slides it in over the chat; a leftward swipe is the "back" gesture.
//      The app's own layout store is kept in the "expanded" state on mobile
//      so the drawer always shows the wide sidebar content, never the 56px
//      rail.
//   2. Settings as the drawer's screens: the app's settings modal renders
//      inside the sidebar column, so on mobile it becomes a navigation stack
//      like an Android settings app — tapping Settings shows the section list
//      (General, Models, …) filling the drawer; selecting one expands the
//      drawer to the full viewport as the settings page; the X or a left
//      swipe goes back to the list, another left swipe back to the sidebar,
//      and a third hides the drawer.
//   3. Session header (session title + Chat/Trajectory mode tabs): hidden on
//      mobile and turned into a dropdown menu under the ⋯ button of the new
//      top bar (tabs stack vertically like a menu).
//   4. A slim top action bar showing the session title next to the ☰ sidebar
//      button, with the ⋯ menu button on the right — an always-visible,
//      Android-gesture-proof affordance.
//   5. Composer toolbar: the model-selection trigger used to get crushed to
//      zero width while its label overlapped the "+" command button. The
//      toolbar now wraps, the trailing group shrinks, the token-context meter
//      is dropped on mobile, and the model name ellipsizes instead of
//      overlapping.
//
// Everything is gated on a `(max-width: <breakpoint>px)` media query (CSS)
// plus the matching JS matchMedia check, so desktop is byte-for-byte
// untouched.
//
// Override the breakpoint (or other knobs) before boot with:
//   window.__BETTER_MOBILE_UI_CONFIG__ = { breakpoint: 820 }
// (read once at apply time).

var module = { exports: {} };
var exports = module.exports;
Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

//#region dsh-plugin-better-mobile-ui:core
/**
 * Config knob read from `window.__BETTER_MOBILE_UI_CONFIG__` at apply time.
 * Supported keys:
 *   - breakpoint: px at and below which the mobile layout engages (default 768).
 */
const CONFIG_KEY = "__BETTER_MOBILE_UI_CONFIG__";
const DEFAULT_BREAKPOINT = 768;
/** Horizontal movement (px) before a drag is treated as a drawer gesture. */
const ENGAGE_PX = 8;
/** Progress at which a released drawer snaps open instead of closed. */
const SNAP_RATIO = 0.45;
/** Horizontal velocity (px/s) that forces a fling open/closed. */
const FLING_PPS = 600;
/** Sidebar drawer max width. */
const SIDEBAR_DRAWER_PX = 320;
/** Header dropdown max width. */
const HEADER_DRAWER_PX = 300;

/** Resolve the configured breakpoint, falling back to the default. */
function resolveBreakpoint() {
	try {
		const config = window[CONFIG_KEY];
		const bp = config !== null && typeof config === "object" && typeof config.breakpoint === "number" ? config.breakpoint : DEFAULT_BREAKPOINT;
		return bp > 0 ? bp : DEFAULT_BREAKPOINT;
	} catch {
		return DEFAULT_BREAKPOINT;
	}
}

/** The stylesheet text for one breakpoint. The element chrome is hidden by
 * default and only the mobile media query reveals it. */
function buildCss(bp) {
	return `
/* The plugin's own chrome never shows outside the mobile breakpoint. */
.bmu-topbar,
.bmu-scrim,
.bmu-settings-back { display: none; }
@media (max-width: ${bp}px) {
	/* The document must never scroll: mobile keyboards resize the layout
	   viewport and a scrollable page lets iOS displace fixed elements. All
	   app scrolling happens in internal containers. */
	html, body { overflow: hidden !important; }

	/* Force the shell grid to hide both side columns; the center takes everything.
	   The frame tracks the visible (visual) viewport height so the composer
	   rides above the on-screen keyboard instead of hiding behind it. */
	[data-bmu-frame] {
		grid-template-columns: 0px minmax(0, 1fr) 0px !important;
		height: var(--bmu-vh, 100dvh) !important;
		/* Hand horizontal pans to JS (drawer swipes); vertical scroll stays native. */
		touch-action: pan-y;
	}
	/* The AppFrame resize handles are meaningless when the columns are drawers. */
	[data-bmu-frame] > [data-bmu-handle] { display: none !important; }

	/* Pin each column to its own grid track: once the sidebar is pulled out
	   of flow (absolute), auto-placement would shift the center/details into
	   the wrong tracks. */
	[data-bmu-frame] > [data-bmu-sidebar] { grid-column: 1; grid-row: 1; }
	[data-bmu-frame] > [data-bmu-center] { grid-column: 2; grid-row: 1; }
	[data-bmu-frame] > [data-bmu-details] { grid-column: 3; grid-row: 1; }

	/* Horizontal pans must reach JS everywhere in the center column, or the
	   browser steals them (pointercancel) for scrolling. Vertical scroll
	   keeps working. The attachment thumbnail rail stays swipeable (pan-x). */
	[data-bmu-center],
	[data-bmu-center] [data-conversation-scroll],
	[data-bmu-center] [data-input-scroll],
	[data-bmu-center] [class*="scroll"] { touch-action: pan-y; }
	[data-bmu-composer] [class*="attachments"] { touch-action: pan-x; }

	/* ── Sidebar drawer (swipe in from the left) ──────────────────────── */
	[data-bmu-frame] > [data-bmu-sidebar] {
		position: absolute !important;
		top: 0;
		bottom: 0;
		left: 0;
		width: min(${SIDEBAR_DRAWER_PX}px, 86vw);
		z-index: 40;
		transform: translateX(-100%);
		/* width is included so the settings page<->list morph animates too. */
		transition: transform 0.28s cubic-bezier(0.4, 0, 0.2, 1), width 0.24s cubic-bezier(0.4, 0, 0.2, 1);
		box-shadow: var(--dsw-shadow-lv3);
		will-change: transform;
	}
	[data-bmu-frame][data-bmu-sidebar-open] > [data-bmu-sidebar] { transform: translateX(0); }
	/* The sidebar shell carries an inline width from the layout store; stretch it to the drawer. */
	[data-bmu-sidebar] [data-slot="sidebar"] > div { width: 100% !important; }

	/* ── Session header menu (dropdown under the ⋯ button) ────────────── */
	[data-bmu-conversation] { position: relative; }
	[data-bmu-header] {
		position: absolute !important;
		box-sizing: border-box;
		top: calc(52px + env(safe-area-inset-top, 0px));
		right: 8px;
		width: min(${HEADER_DRAWER_PX}px, calc(100vw - 16px));
		z-index: 42;
		background: var(--dsw-alias-bg-base);
		border: 1px solid var(--dsw-alias-border-l2);
		border-radius: 12px;
		box-shadow: var(--dsw-shadow-lv3);
		padding: 10px;
		opacity: 0;
		visibility: hidden;
		transform: translateY(-6px);
		pointer-events: none;
		transition: opacity 0.16s ease, transform 0.16s ease, visibility 0.16s;
	}
	[data-bmu-header]:after { display: none !important; }
	[data-bmu-frame][data-bmu-header-open] [data-bmu-header] {
		opacity: 1;
		visibility: visible;
		transform: translateY(0);
		pointer-events: auto;
	}
	/* Turn the horizontal mode tabs into a vertical menu. */
	[data-bmu-header] > div[class$="tabs"] {
		flex-direction: column;
		align-items: stretch;
		gap: 2px;
		margin-top: 12px;
		padding-left: 0;
	}
	[data-bmu-header] > div[class$="tabs"] > button[class$="tab"] {
		padding: 10px 12px;
		border-radius: 10px;
		text-align: left;
	}
	[data-bmu-header] > div[class$="tabs"] > button[class$="tab"]:after { display: none; }
	[data-bmu-header] > div[class$="tabs"] > button[class$="tabActive"] { background: var(--dsw-alias-interactive-bg-hover); }

	/* ── Top action bar (sidebar button · session title · ⋯ menu) ────── */
	.bmu-topbar {
		display: flex;
		box-sizing: border-box;
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		height: 48px;
		padding: calc(6px + env(safe-area-inset-top, 0px)) 10px 6px;
		z-index: 38;
		justify-content: flex-start;
		align-items: center;
		/* A fully opaque fill (no backdrop-filter: fixed elements with it can
		   vanish when the mobile keyboard opens on some Android compositors),
		   with a gradient below the bar so the content flows underneath. */
		--bmu-bar-fill: var(--dsw-alias-bg-base);
		background: var(--bmu-bar-fill);
	}
	.bmu-topbar::after {
		content: "";
		position: absolute;
		top: 100%;
		left: 0;
		right: 0;
		height: 24px;
		pointer-events: none;
		background: linear-gradient(to bottom, var(--bmu-bar-fill), transparent);
	}
	.bmu-topbar-title {
		flex: 1;
		min-width: 0;
		margin: 0 6px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		text-align: left;
		font-size: 15px;
		font-weight: 500;
		line-height: 22px;
		color: var(--dsw-alias-label-primary);
	}
	.bmu-topbar-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		box-sizing: border-box;
		width: 36px;
		height: 36px;
		padding: 0;
		border: none;
		border-radius: 10px;
		background: transparent;
		color: var(--dsw-alias-label-secondary);
		cursor: pointer;
	}
	.bmu-topbar-btn:active { background: var(--dsw-alias-interactive-bg-hover); }

	/* ── Send-while-running button ──────────────────────────────────────
	   When the agent runs, the composer's primary button becomes Stop. This
	   adds a send button that reuses the app's own accelerated-submit path
	   (Cmd/Ctrl+Enter), queueing the message without stopping the run. */
	.bmu-running-send {
		background: var(--dsw-alias-button-info-fill);
		color: #fff;
		cursor: pointer;
		border: none;
		border-radius: 999px;
		flex: none;
		place-items: center;
		width: 34px;
		height: 34px;
		display: grid;
		transform: translateY(-2px);
	}
	.bmu-running-send:hover:not(:disabled) { background: var(--dsw-alias-button-info-hover); }
	.bmu-running-send:disabled { opacity: 0.4; cursor: default; }

	/* ── Composer toolbar: no more model-name/icon overlap ────────────── */
	[data-bmu-composer-row] {
		flex-wrap: wrap;
		gap: 8px;
		padding: 4px 8px 8px;
	}
	[data-bmu-composer-tools] { flex: 0 1 auto; min-width: 0; gap: 8px; }
	[data-bmu-composer-trailing] {
		flex: 1 1 auto;
		min-width: 0;
		justify-content: flex-end;
		gap: 8px;
	}
	[data-bmu-model-select] { min-width: 104px; flex: 0 1 auto; max-width: 52vw; }
	[data-bmu-model-select] [aria-haspopup="menu"] { max-width: 100%; }
	/* The token-context meter is dropped on mobile so the toolbar stays one line. */
	[data-bmu-composer] [data-bmu-meter] { display: none !important; }

	/* ── Shared scrim behind the drawers ──────────────────────────────── */
	.bmu-scrim {
		display: block;
		position: fixed;
		inset: 0;
		z-index: 39;
		background: var(--dsw-alias-bg-mask-1, rgba(0, 0, 0, 0.24));
		opacity: 0;
		pointer-events: none;
		transition: opacity 0.25s ease;
	}
	.bmu-scrim.bmu-scrim-visible { opacity: 1; pointer-events: auto; }

	/* ── Settings as the drawer's screens ───────────────────────────────
	   The app renders its settings modal inside the sidebar column. On
	   mobile it becomes two drawer "screens": the section list fills the
	   drawer (nav mode), and selecting a section expands the drawer to the
	   full viewport (page mode). */
	[data-bmu-settings-mask] {
		background: transparent !important;
		backdrop-filter: none !important;
	}
	[data-bmu-settings-panel] {
		position: absolute !important;
		inset: 0;
		width: 100% !important;
		max-width: none !important;
		height: 100% !important;
		border-radius: 0 !important;
		box-shadow: none !important;
	}
	[data-bmu-frame][data-bmu-settings-nav] [data-bmu-settings-navcol] { width: 100% !important; }
	[data-bmu-frame][data-bmu-settings-nav] [data-bmu-settings-content] { display: none !important; }
	[data-bmu-frame][data-bmu-settings-nav] [class*="navTitle"] {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.bmu-settings-back {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		flex: none;
		order: -1;
		width: 24px;
		height: 24px;
		padding: 0;
		border: none;
		border-radius: 8px;
		background: transparent;
		color: var(--dsw-alias-label-secondary);
		cursor: pointer;
	}
	.bmu-settings-back:active { background: var(--dsw-alias-interactive-bg-hover); }
	/* Page mode: the drawer becomes the full-viewport settings page. */
	[data-bmu-frame][data-bmu-settings-page] > [data-bmu-sidebar] {
		width: 100vw !important;
		transform: translateX(0) !important;
		transition: width 0.24s cubic-bezier(0.4, 0, 0.2, 1), transform 0.28s cubic-bezier(0.4, 0, 0.2, 1);
	}
	[data-bmu-frame][data-bmu-settings-page] [data-bmu-settings-navcol] { display: none !important; }
	[data-bmu-frame][data-bmu-settings-page] [data-bmu-settings-content] { display: flex !important; }
}
`;
}

/** Clamp a number into [min, max]. */
function clamp(value, min, max) {
	return Math.min(max, Math.max(min, value));
}

/** Inline hamburger icon (sidebar drawer). */
function hamburgerIcon() {
	return `<svg width="18" height="18" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`;
}

/** Inline "more" icon (header/session menu drawer). */
function moreIcon() {
	return `<svg width="18" height="18" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="4" cy="8" r="1.4" fill="currentColor"/><circle cx="8" cy="8" r="1.4" fill="currentColor"/><circle cx="12" cy="8" r="1.4" fill="currentColor"/></svg>`;
}

/** Inline back arrow (settings nav screen). */
function backIcon() {
	return `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M10.5 3.5L5.5 8l5 4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

/** Inline send (up-right arrow) for the send-while-running button. */
function sendIcon() {
	return `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 2.5v10M4.2 6.3L8 2.5l3.8 3.8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}

/**
 * Mount the mobile UI fixes on the live document. Idempotent per plugin
 * instance; returns a disposer that removes every global write.
 * @param ctx - client root context (injects the `layout` service).
 */
function mountBetterMobileUI(ctx) {
	const breakpoint = resolveBreakpoint();
	const styleTag = document.createElement("style");
	styleTag.dataset.plugin = "dsh-plugin-better-mobile-ui";
	styleTag.dataset.pluginCss = "dsh-plugin-better-mobile-ui/styles";
	styleTag.textContent = buildCss(breakpoint);
	document.head.appendChild(styleTag);

	let media = null;
	try {
		media = window.matchMedia(`(max-width: ${breakpoint}px)`);
	} catch {
		media = null;
	}
	const isMobile = () => media === null || media.matches;

	// ---- tagged elements (stable handles over hashed class names) ----
	let frame = null;
	let sidebarCol = null;
	let headerEl = null;
	let convRoot = null;
	let scrim = null;
	let topBar = null;
	let attrObserver = null;
	let domObserver = null;
	let dragging = null; // { pointerId, drawer, startX, startY, startOffset, engaged, lastX, lastT, vx, sign, kind }
	let lastDragEnd = 0;
	let disposed = false;

	// Settings-as-drawer-screens state. The app's settings modal renders inside
	// the sidebar column; "nav" shows its section list filling the drawer, and
	// "page" expands the drawer to the full viewport for the selected section.
	let settingsMode = "off"; // "off" | "nav" | "page"
	let settingsMaskEl = null;
	let settingsPanelEl = null;
	let settingsNavColEl = null;
	let settingsContentEl = null;
	let settingsCloseEl = null;
	let settingsTriggerEl = null;
	let settingsBackBtn = null;

	// ---- scrim ----
	function ensureScrim() {
		if (scrim !== null && scrim.isConnected) return scrim;
		scrim = document.createElement("div");
		scrim.className = "bmu-scrim";
		scrim.addEventListener("click", () => {
			setOpen("sidebar", false);
			setOpen("header", false);
		});
		document.body.appendChild(scrim);
		return scrim;
	}
	/** progress: 0..1 drawer open progress; dragging: keep the inline opacity live. */
	function showScrim(progress, dragging) {
		ensureScrim();
		if (dragging) scrim.style.opacity = String(0.32 * progress);
		else scrim.style.opacity = "";
		scrim.classList.toggle("bmu-scrim-visible", progress > 0.01);
	}

	// ---- top action bar ----
	let topBarTitle = null;
	let topBarHeaderBtn = null;
	function ensureTopBar() {
		if (topBar !== null && topBar.isConnected) return topBar;
		topBar = document.createElement("div");
		topBar.className = "bmu-topbar";
		const sidebarBtn = document.createElement("button");
		sidebarBtn.type = "button";
		sidebarBtn.className = "bmu-topbar-btn";
		sidebarBtn.setAttribute("aria-label", "Open sidebar");
		sidebarBtn.innerHTML = hamburgerIcon();
		sidebarBtn.addEventListener("click", () => {
			if (isOpen("sidebar")) setOpen("sidebar", false);
			else setOpen("sidebar", true);
		});
		topBarTitle = document.createElement("span");
		topBarTitle.className = "bmu-topbar-title";
		topBarTitle.textContent = "";
		topBarHeaderBtn = document.createElement("button");
		topBarHeaderBtn.type = "button";
		topBarHeaderBtn.className = "bmu-topbar-btn";
		topBarHeaderBtn.setAttribute("aria-label", "Open session menu");
		topBarHeaderBtn.innerHTML = moreIcon();
		topBarHeaderBtn.addEventListener("click", () => {
			if (isOpen("header")) setOpen("header", false);
			else setOpen("header", true);
		});
		topBar.append(sidebarBtn, topBarTitle, topBarHeaderBtn);
		document.body.appendChild(topBar);
		return topBar;
	}
	/** Mirror the current session title into the top bar; hide the ⋯ button while no session header exists. */
	function syncTopBarTitle() {
		if (topBar === null) return;
		if (headerEl !== null && headerEl.isConnected && getComputedStyle(headerEl).display !== "none") {
			const crumb = headerEl.querySelector('[class*="crumbCurrent"], [class*="crumb"]');
			const title = crumb !== null ? crumb.textContent.trim() : "";
			if (topBarTitle.textContent !== title) topBarTitle.textContent = title;
			topBarTitle.style.visibility = "";
			if (topBarHeaderBtn !== null) topBarHeaderBtn.style.display = "";
		} else {
			if (topBarTitle.textContent !== "") topBarTitle.textContent = "";
			if (topBarHeaderBtn !== null) topBarHeaderBtn.style.display = "none";
		}
	}

	// ---- open/close state (data attributes on the frame drive the CSS) ----
	function isOpen(side) {
		return frame !== null && frame.hasAttribute(side === "sidebar" ? "data-bmu-sidebar-open" : "data-bmu-header-open");
	}
	function setOpen(side, open) {
		if (frame === null) return;
		// Only one surface at a time: opening a drawer closes the menu and vice versa.
		if (open && side === "sidebar") setOpen("header", false);
		if (open && side === "header") setOpen("sidebar", false);
		frame.toggleAttribute(side === "sidebar" ? "data-bmu-sidebar-open" : "data-bmu-header-open", open);
		const el = side === "sidebar" ? sidebarCol : headerEl;
		if (el !== null) {
			// Drop the drag-time inline transform so the CSS transition takes over
			// from the position the finger left the drawer at.
			el.style.transform = "";
			el.style.transition = "";
		}
		// The settings screens live inside the sidebar drawer: closing the drawer
		// leaves them (reopening restores them via reconcileSettings).
		if (side === "sidebar" && !open) setSettingsMode("off");
		// The scrim belongs to the sidebar drawer; the dropdown is dismissed by taps.
		if (side === "sidebar") showScrim(open ? 1 : 0, false);
		// The drawer must show the wide sidebar, not the collapsed rail.
		if (open && side === "sidebar") ensureSidebarExpanded();
	}
	function drawerWidth(side) {
		const el = side === "sidebar" ? sidebarCol : headerEl;
		if (el !== null && el.isConnected) {
			const w = el.getBoundingClientRect().width;
			if (w > 0) return w;
		}
		const max = side === "sidebar" ? SIDEBAR_DRAWER_PX : HEADER_DRAWER_PX;
		return Math.min(max, window.innerWidth * 0.86);
	}

	// ---- keep the app-side sidebar state expanded on mobile ----
	// The layout store only flips `narrowExpanded` once the AppFrame has
	// measured the viewport and called setNarrow; a toggle fired before that
	// silently toggles the width preference instead. So we verify the frame
	// attribute flipped and retry on a short schedule until it does.
	let expandTimer = 0;
	function ensureSidebarExpanded() {
		if (!isMobile() || frame === null || disposed) return;
		if (!frame.hasAttribute("data-sidebar-collapsed")) return;
		try {
			ctx.layout.toggleSidebar();
		} catch (error) {
			// layout service not wired yet (pre-render); retry below.
		}
		if (expandTimer !== 0) return;
		let attempts = 0;
		const tick = () => {
			expandTimer = 0;
			if (disposed || frame === null) return;
			if (!frame.hasAttribute("data-sidebar-collapsed")) return;
			attempts += 1;
			if (attempts > 8) return;
			try {
				ctx.layout.toggleSidebar();
			} catch (error) {
				/* keep retrying */
			}
			expandTimer = window.setTimeout(tick, attempts <= 2 ? 60 : 250);
		};
		expandTimer = window.setTimeout(tick, 60);
	}

	// ---- element discovery / tagging (stable selectors, idempotent) ----
	function tagFrame() {
		const rootSlot = document.querySelector('[data-slot="root"]');
		if (rootSlot === null) return false;
		const f = rootSlot.firstElementChild;
		if (f === null) return false;
		if (f !== frame) {
			frame = f;
			frame.setAttribute("data-bmu-frame", "");
			if (attrObserver !== null) {
				attrObserver.disconnect();
				attrObserver = null;
			}
		}
		if (sidebarCol === null || !sidebarCol.isConnected) {
			sidebarCol = null;
			const children = [...f.children];
			let col = children.find((c) => typeof c.className === "string" && c.className.includes("sidebarCol"));
			if (col === void 0) col = children[0] ?? null;
			for (const c of children) {
				const cls = typeof c.className === "string" ? c.className : "";
				if (cls.includes("handle")) c.setAttribute("data-bmu-handle", "");
				else if (c === col) {
					sidebarCol = c;
					c.setAttribute("data-bmu-sidebar", "");
				} else if (cls.includes("centerCol")) c.setAttribute("data-bmu-center", "");
				else if (cls.includes("detailsCol")) c.setAttribute("data-bmu-details", "");
			}
			if (sidebarCol === null && children.length > 0) {
				sidebarCol = children[0];
				sidebarCol.setAttribute("data-bmu-sidebar", "");
			}
		}
		const header = document.querySelector('[data-slot="conversation"] header');
		if (header !== null) {
			if (header !== headerEl) {
				headerEl = header;
				headerEl.setAttribute("data-bmu-header", "");
			}
			const root = header.parentElement;
			if (root !== null && root !== convRoot) {
				convRoot = root;
				convRoot.setAttribute("data-bmu-conversation", "");
			}
		}
		if (attrObserver === null && frame !== null) {
			attrObserver = new MutationObserver(ensureSidebarExpanded);
			attrObserver.observe(frame, {
				attributes: true,
				attributeFilter: ["data-sidebar-collapsed"]
			});
			// The observer only fires on changes; a sidebar that is already in
			// the collapsed rail never changes on its own, so kick the sync once.
			ensureSidebarExpanded();
		}
		return true;
	}
	function tagComposer() {
		const card = document.querySelector("[data-composer-card]");
		if (card === null) return;
		card.setAttribute("data-bmu-composer", "");
		let row = card.querySelector(':scope > div[class*="row"]');
		if (row === null) row = card.querySelector('div[class*="row"]');
		if (row !== null) {
			row.setAttribute("data-bmu-composer-row", "");
			const tools = row.querySelector('div[class*="tools"]');
			if (tools !== null) tools.setAttribute("data-bmu-composer-tools", "");
			const trailing = row.querySelector('div[class*="trailing"]');
			if (trailing !== null) {
				trailing.setAttribute("data-bmu-composer-trailing", "");
				// The token-context meter is a direct <span> child of the trailing
				// group; it is the first thing to drop so the toolbar fits on one
				// line. (The model trigger's label is a nested span, not a child.)
				const meter = trailing.querySelector(":scope > span");
				if (meter !== null) meter.setAttribute("data-bmu-meter", "");
			}
		}
		const trigger = card.querySelector('button[aria-haspopup="menu"]');
		if (trigger !== null && trigger.parentElement !== null) {
			trigger.parentElement.setAttribute("data-bmu-model-select", "");
		}
	}
	/** While the agent runs, the composer's primary button becomes Stop; add a
	 * send button that reuses the app's accelerated-submit path (Cmd/Ctrl+Enter)
	 * so the user can queue a message without stopping the run. */
	let runningSendBtn = null;
	function syncComposerRunningSend() {
		if (!isMobile()) {
			if (runningSendBtn !== null && runningSendBtn.isConnected) runningSendBtn.remove();
			runningSendBtn = null;
			return;
		}
		const card = document.querySelector("[data-composer-card]");
		if (card === null) return;
		const trailing = card.querySelector("[data-bmu-composer-trailing]");
		if (trailing === null) return;
		const primaries = [...trailing.querySelectorAll('button[class*="primary"]')];
		const primary = primaries[primaries.length - 1];
		// The primary button shows the square stop glyph while a root agent runs.
		const running = primary !== void 0 && primary.querySelector('rect[x="3"][y="3"][width="10"]') !== null;
		if (!running) {
			if (runningSendBtn !== null && runningSendBtn.isConnected) runningSendBtn.remove();
			runningSendBtn = null;
			return;
		}
		const textarea = card.querySelector("textarea");
		const mirror = card.querySelector("[data-input-mirror]");
		const draftEmpty = (mirror !== null ? mirror.textContent : textarea !== null ? textarea.value : "").trim() === "";
		const textareaLocked = textarea === null || textarea.disabled || textarea.readOnly;
		if (runningSendBtn !== null && runningSendBtn.isConnected) {
			runningSendBtn.disabled = draftEmpty || textareaLocked;
			return;
		}
		runningSendBtn = document.createElement("button");
		runningSendBtn.type = "button";
		runningSendBtn.className = "bmu-running-send";
		runningSendBtn.setAttribute("aria-label", "Send message");
		runningSendBtn.innerHTML = sendIcon();
		runningSendBtn.disabled = draftEmpty || textareaLocked;
		runningSendBtn.addEventListener("click", () => {
			if (textarea === null) return;
			textarea.focus();
			// The app handles Cmd/Ctrl+Enter while running as queue/steer submit.
			textarea.dispatchEvent(new KeyboardEvent("keydown", {
				key: "Enter",
				code: "Enter",
				ctrlKey: true,
				bubbles: true,
				cancelable: true,
				isComposing: false
			}));
		});
		primary.parentElement.insertBefore(runningSendBtn, primary);
	}
	function ensureTagged() {
		tagFrame();
		tagComposer();
		tagSettings();
		reconcileSettings();
		syncComposerRunningSend();
		syncTopBarTitle();
	}

	// ---- settings-as-drawer-screens ----
	function tagSettings() {
		if (sidebarCol === null) return;
		const trigger = sidebarCol.querySelector('[data-slot="sidebar.settings"] button[aria-haspopup="dialog"]');
		if (trigger !== null && trigger !== settingsTriggerEl) {
			settingsTriggerEl = trigger;
			settingsTriggerEl.setAttribute("data-bmu-settings-trigger", "");
		}
		const dialog = sidebarCol.querySelector('[role="dialog"]');
		if (dialog === null) {
			settingsMaskEl = settingsPanelEl = settingsNavColEl = settingsContentEl = settingsCloseEl = null;
			return;
		}
		if (dialog !== settingsPanelEl) {
			settingsPanelEl = dialog;
			settingsPanelEl.setAttribute("data-bmu-settings-panel", "");
			const mask = dialog.previousElementSibling;
			if (mask !== null && typeof mask.className === "string" && mask.className.includes("mask")) {
				settingsMaskEl = mask;
				settingsMaskEl.setAttribute("data-bmu-settings-mask", "");
			}
			const navCol = dialog.querySelector('[class$="nav"]');
			if (navCol !== null) {
				settingsNavColEl = navCol;
				settingsNavColEl.setAttribute("data-bmu-settings-navcol", "");
			}
			const content = dialog.querySelector('[class$="content"]');
			if (content !== null) {
				settingsContentEl = content;
				settingsContentEl.setAttribute("data-bmu-settings-content", "");
			}
			const close = dialog.querySelector('[class$="close"]');
			if (close !== null) {
				settingsCloseEl = close;
				settingsCloseEl.setAttribute("data-bmu-settings-close", "");
			}
			ensureSettingsBackBtn();
		}
	}
	/** A back arrow on the settings nav title row (nav mode, mobile only). */
	function ensureSettingsBackBtn() {
		if (!isMobile()) return;
		const titleRow = settingsNavColEl !== null ? settingsNavColEl.querySelector('[class*="navTitle"]') : null;
		if (titleRow === null) return;
		if (settingsBackBtn !== null && settingsBackBtn.isConnected && settingsBackBtn.parentElement === titleRow) return;
		settingsBackBtn = document.createElement("button");
		settingsBackBtn.type = "button";
		settingsBackBtn.className = "bmu-settings-back";
		settingsBackBtn.setAttribute("aria-label", "Back to sidebar");
		settingsBackBtn.innerHTML = backIcon();
		settingsBackBtn.addEventListener("click", () => {
			closeSettingsModal();
			setSettingsMode("off");
		});
		titleRow.appendChild(settingsBackBtn);
	}
	/** Switch the settings surface: "off" hides it, "nav" shows the section menu
	 * in the drawer, "page" expands the drawer to the full-viewport page. */
	function setSettingsMode(mode) {
		settingsMode = mode;
		if (frame === null) return;
		frame.toggleAttribute("data-bmu-settings-nav", mode === "nav");
		frame.toggleAttribute("data-bmu-settings-page", mode === "page");
		if (mode !== "off" && !isOpen("sidebar")) setOpen("sidebar", true);
		// Drop any drag-time inline transform so the CSS transition animates
		// the drawer from the finger's position to its new screen.
		if (sidebarCol !== null) {
			sidebarCol.style.transform = "";
			sidebarCol.style.transition = "";
		}
		ensureSettingsBackBtn();
		// The modal mounts right after the trigger click; tag it as soon as it
		// exists so nav taps are recognized immediately (not after the debounce).
		if (mode !== "off") window.setTimeout(() => {
			if (disposed) return;
			tagSettings();
			ensureSettingsBackBtn();
		}, 0);
	}
	/** Keep the mode consistent with the DOM (the modal may close itself). */
	function reconcileSettings() {
		if (frame === null) return;
		const dialog = sidebarCol !== null ? sidebarCol.querySelector('[role="dialog"]') : null;
		if (dialog === null) {
			if (settingsMode !== "off") setSettingsMode("off");
			return;
		}
		if (settingsMode === "off" && isOpen("sidebar")) {
			// The modal opened while the drawer is showing (e.g. onboarding):
			// treat it as the settings nav screen.
			setSettingsMode("nav");
		}
	}
	/** Close the app's settings modal (its own onClose handler) via its mask. */
	function closeSettingsModal() {
		if (settingsMaskEl !== null && settingsMaskEl.isConnected) settingsMaskEl.click();
		else if (settingsCloseEl !== null && settingsCloseEl.isConnected) settingsCloseEl.click();
	}

	// ---- gesture helpers ----
	/** Whether the pointer went down on a transient popup (menu/dialog).
	 * The settings panel is NOT one: on mobile it is a full-screen page the
	 * back-swipe must work on. */
	function onPopup(target) {
		if (target === null || typeof target.closest !== "function") return false;
		return target.closest('[role="menu"], [role="dialog"]:not([data-bmu-settings-panel]), [data-bmu-scrim]') !== null;
	}
	/** Whether the element (or an ancestor up to the frame) can scroll horizontally. */
	function onHorizontalScroller(target) {
		for (let n = target; n !== null && n !== frame && n !== document.body; n = n.parentElement) {
			if (n.nodeType !== 1) continue;
			const cs = getComputedStyle(n);
			if ((cs.overflowX === "auto" || cs.overflowX === "scroll") && n.scrollWidth > n.clientWidth + 2) return true;
		}
		return false;
	}
	/** Whether the pointer went down on an interactive control (buttons, inputs, tabs…).
	 * Note: the composer's <textarea> is intentionally NOT skipped — swiping on the
	 * message box (thumb height) is a primary drawer gesture. */
	function onInteractive(target) {
		if (target === null || typeof target.closest !== "function") return false;
		return target.closest('button, a, input, select, [role="button"], [role="tab"], [role="menuitem"], [role="menuitemradio"], [contenteditable], label, [data-bmu-topbar]') !== null;
	}

	// ---- drawer gestures (pointer capture at the document level) ----
	// The leftward swipe is a universal "back" that mirrors the drawer motion:
	// the drawer slides in on a right-swipe, so going back (settings-page →
	// settings-list → sidebar → hidden) is a left-swipe.
	function onPointerDown(event) {
		if (!isMobile() || frame === null || dragging !== null) return;
		const x = event.clientX;
		const sOpen = isOpen("sidebar");
		let drawer = null;
		let kind = "open";
		if (settingsMode === "page") {
			// Full-screen settings page: a left swipe goes back to the settings
			// list (the nav screen) in the drawer.
			if (!onPopup(event.target)) {
				drawer = "sidebar";
				kind = "back-page";
			}
		} else if (settingsMode === "nav") {
			// Settings list in the drawer: a left swipe closes the modal and
			// returns to the sidebar screen (drawer stays open).
			if (!onPopup(event.target) && !onHorizontalScroller(event.target)) {
				drawer = "sidebar";
				kind = "nav";
			}
		} else if (sOpen) {
			// Sidebar screen: a left drag closes the drawer with the finger.
			drawer = "sidebar";
			kind = "close";
		} else {
			// Nothing open: a horizontal drag to the right (anywhere, including
			// the message box at thumb height) opens the sidebar. The header
			// menu is a ⋯-button dropdown, not a swipe surface.
			if (!onPopup(event.target) && !onHorizontalScroller(event.target) && !onInteractive(event.target)) {
				drawer = "sidebar";
				kind = "open";
			}
		}
		if (drawer === null) return;
		dragging = {
			pointerId: event.pointerId,
			drawer,
			kind,
			startX: x,
			startY: event.clientY,
			// "close", "nav" and "back-page" all start from the open position.
			startOffset: kind === "close" || kind === "nav" || kind === "back-page" ? 1 : 0,
			engaged: false,
			lastX: x,
			lastT: performance.now(),
			vx: 0,
			sign: 1
		};
	}
	/** Undo the drag-side effects and drop the gesture. */
	function abortDrag() {
		dragging = null;
		if (frame !== null) frame.style.touchAction = "";
		document.body.style.userSelect = "";
	}
	function onPointerMove(event) {
		if (dragging === null || event.pointerId !== dragging.pointerId) return;
		const dx = event.clientX - dragging.startX;
		const dy = event.clientY - dragging.startY;
		if (!dragging.engaged) {
			if (Math.abs(dx) < ENGAGE_PX || Math.abs(dx) <= Math.abs(dy) * 1.15) return;
			switch (dragging.kind) {
				case "open":
					// Opens by dragging right.
					if (dx < 0) { abortDrag(); return; }
					break;
				case "close":
				case "nav":
				case "back-page":
					// All the "back" gestures drag left (the drawer follows the
					// finger); a right swipe does nothing.
					if (dx > 0) { abortDrag(); return; }
					break;
			}
			dragging.engaged = true;
			if (frame !== null) frame.style.touchAction = "none";
			document.body.style.userSelect = "none";
		}
		const width = drawerWidth(dragging.drawer);
		const progress = clamp(dragging.startOffset + dx / width, 0, 1);
		const el = sidebarCol;
		if (el !== null) {
			el.style.transition = "none";
			el.style.transform = `translateX(${(progress - 1) * width}px)`;
		}
		showScrim(progress, true);
		const now = performance.now();
		const dt = now - dragging.lastT;
		if (dt > 0) {
			dragging.vx = (event.clientX - dragging.lastX) / dt;
			dragging.lastX = event.clientX;
			dragging.lastT = now;
		}
	}
	function finishDrag(cancelled) {
		const d = dragging;
		dragging = null;
		if (frame !== null) frame.style.touchAction = "";
		document.body.style.userSelect = "";
		if (d === null) return;
		if (!d.engaged) return;
		const width = drawerWidth(d.drawer);
		let progress;
		if (cancelled) {
			progress = d.startOffset;
		} else {
			progress = clamp(d.startOffset + (d.lastX - d.startX) / width, 0, 1);
			if (Math.abs(d.vx) > FLING_PPS / 1000) progress = d.vx > 0 ? 1 : 0;
			else progress = progress >= SNAP_RATIO ? 1 : 0;
		}
		// The release decision is per-screen; the CSS width/transform
		// transitions animate the drawer from the finger's position.
		if (d.kind === "back-page") {
			if (progress >= 0.5) setSettingsMode("page"); // snapped back to the page
			else setSettingsMode("nav"); // to the settings list
		} else if (d.kind === "nav") {
			if (progress >= 0.5) setSettingsMode("nav"); // snapped back to the list
			else {
				closeSettingsModal();
				setSettingsMode("off"); // back to the sidebar screen
			}
		} else {
			setOpen(d.drawer, progress >= 0.5);
		}
		lastDragEnd = performance.now();
	}
	function onPointerUp(event) {
		if (dragging !== null && event.pointerId === dragging.pointerId) finishDrag(false);
	}
	function onPointerCancel(event) {
		if (dragging !== null && event.pointerId === dragging.pointerId) finishDrag(true);
	}
	function onClick(event) {
		if (!isMobile()) return;
		if (performance.now() - lastDragEnd < 400) return;
		const t = event.target;
		const inSettings = (settingsPanelEl !== null && settingsPanelEl.contains(t)) || (settingsMaskEl !== null && settingsMaskEl.contains(t));
		if (inSettings) {
			if (settingsMode === "page") {
				// The settings page is full-screen; only the X is special: it
				// goes BACK to the settings menu (modal stays open).
				if (settingsCloseEl !== null && settingsCloseEl.contains(t)) {
					event.preventDefault();
					event.stopPropagation();
					setSettingsMode("nav");
				}
				return; // never close the drawer while the settings page is open
			}
			// Nav mode: a section tap drills into the full-screen page.
			if (typeof t.closest === "function" && t.closest('[class*="navCell"]') !== null) {
				setSettingsMode("page");
				return;
			}
			// Any other tap inside the settings dialog in nav mode: React's
			// mask handler closes the modal; the drawer stays open on the
			// sidebar screen.
			setSettingsMode("off");
			return;
		}
		if (settingsMode !== "off") {
			// Tapped outside the settings surface: leave it and close the drawer.
			setSettingsMode("off");
			setOpen("sidebar", false);
			return;
		}
		// The settings trigger opens the modal; keep the drawer open so it
		// becomes the settings nav screen.
		if (settingsTriggerEl !== null && settingsTriggerEl.contains(t)) {
			setSettingsMode("nav");
			return;
		}
		// Clicks inside the ⋯ menu never dismiss it — not tabs, crumbs, or any
		// action button (e.g. the cost-lens cheapass toggle). It closes only
		// when the ⋯ button is tapped again or the user taps outside (below).
		if (headerEl !== null && headerEl.contains(t)) {
			return;
		}
		// Tap anywhere outside the dropdown (but not the ⋯ button) dismisses it.
		if (isOpen("header") && (topBar === null || !topBar.contains(t))) {
			setOpen("header", false);
		}
		// Opening a session (or starting a new one) closes the drawer; expanding
		// a workspace, its action buttons, search, etc. keep it open.
		if (sidebarCol !== null && sidebarCol.contains(t)) {
			const onSessionRow = typeof t.closest === "function" && t.closest('[class*="sessionRow"]') !== null;
			const onActionBtn = typeof t.closest === "function" && t.closest('button[aria-label^="Session actions"], button[aria-label^="Workspace actions"]') !== null;
			const onNewSession = typeof t.closest === "function" && t.closest('button[class*="newSession"]') !== null;
			if (onSessionRow && !onActionBtn || onNewSession) setOpen("sidebar", false);
		}
	}
	function onKeyDown(event) {
		// Plain Enter in the composer inserts a newline instead of submitting;
		// the blue send button is the only submit path on mobile.
		if (isMobile() && event.key === "Enter" && !event.shiftKey && !event.ctrlKey && !event.metaKey && !event.altKey && !event.isComposing) {
			const target = event.target;
			if (target !== null && target.tagName === "TEXTAREA" && target.closest("[data-composer-card]") !== null && target.getAttribute("aria-haspopup") !== "menu") {
				// Don't steal Enter from an open suggestion/menu popup.
				const popupOpen = document.querySelector('[role="listbox"], [role="menu"], [data-command-menu]') !== null;
				if (!popupOpen) {
					event.preventDefault();
					event.stopPropagation();
					try {
						document.execCommand("insertText", false, "\n");
					} catch (error) {
						/* insertion unavailable; Enter is simply swallowed */
					}
					return;
				}
			}
		}
		if (event.key !== "Escape") return;
		if (settingsMode === "page") {
			// First Escape on the settings page goes back to the settings menu.
			setSettingsMode("nav");
			return;
		}
		if (settingsMode === "nav") closeSettingsModal();
		setSettingsMode("off");
		setOpen("sidebar", false);
		setOpen("header", false);
	}
	function onMediaChange() {
		ensureTagged();
		if (!isMobile()) {
			setSettingsMode("off");
			setOpen("sidebar", false);
			setOpen("header", false);
			return;
		}
		ensureSidebarExpanded();
	}

	// ---- pin the top bar to the visual viewport + keyboard-aware height ----
	// Mobile keyboards (and pinch zoom) can shift the layout viewport under a
	// `position: fixed` element; re-anchoring to visualViewport.offsetTop
	// keeps the bar pinned to what the user actually sees. The same viewport
	// height is published as `--bmu-vh` so the app frame (and the composer
	// pinned to its bottom) rides above the on-screen keyboard. The value is
	// cleared again when the keyboard is gone (the CSS falls back to 100dvh),
	// and a slow interval re-syncs it in case a keyboard show/hide event was
	// missed — that is what makes the composer occasionally stick raised.
	let vvUnpin = null;
	let vhSyncTimer = 0;
	let lastVhValue = null;
	function pinTopBar() {
		const vv = window.visualViewport;
		if (vv === null || typeof vv.addEventListener !== "function") return;
		const apply = () => {
			if (disposed) return;
			const vh = Math.round(vv.height);
			const layout = window.innerHeight;
			// Keyboard (and pinch zoom) gone: drop the override so the CSS
			// fallback (100dvh) takes over; otherwise publish the visible height.
			const next = vh >= layout - 1 ? null : `${vh}px`;
			if (next !== lastVhValue) {
				lastVhValue = next;
				if (next === null) document.documentElement.style.removeProperty("--bmu-vh");
				else document.documentElement.style.setProperty("--bmu-vh", next);
			}
			if (!isMobile()) return;
			const top = Math.round(vv.offsetTop);
			if (topBar !== null && topBar.isConnected && topBar.style.top !== `${top}px`) topBar.style.top = `${top}px`;
		};
		apply();
		vv.addEventListener("resize", apply);
		vv.addEventListener("scroll", apply);
		window.addEventListener("resize", apply);
		window.addEventListener("orientationchange", apply);
		vhSyncTimer = window.setInterval(apply, 1000);
		vvUnpin = () => {
			vv.removeEventListener("resize", apply);
			vv.removeEventListener("scroll", apply);
			window.removeEventListener("resize", apply);
			window.removeEventListener("orientationchange", apply);
			window.clearInterval(vhSyncTimer);
			document.documentElement.style.removeProperty("--bmu-vh");
		};
	}

	// ---- boot ----
	ensureTagged();
	ensureTopBar();
	syncTopBarTitle();
	ensureSidebarExpanded();
	pinTopBar();
	document.addEventListener("pointerdown", onPointerDown, true);
	window.addEventListener("pointermove", onPointerMove, true);
	window.addEventListener("pointerup", onPointerUp, true);
	window.addEventListener("pointercancel", onPointerCancel, true);
	document.addEventListener("click", onClick, true);
	window.addEventListener("keydown", onKeyDown, true);
	if (media !== null) media.addEventListener("change", onMediaChange);
	// The conversation/composer remounts per session; re-tag when the tree changes.
	let tagTimer = 0;
	domObserver = new MutationObserver(() => {
		if (tagTimer !== 0) return;
		tagTimer = window.setTimeout(() => {
			tagTimer = 0;
			if (disposed) return;
			ensureTagged();
		}, 60);
	});
	domObserver.observe(document.body, { childList: true, subtree: true });

	return () => {
		disposed = true;
		if (tagTimer !== 0) window.clearTimeout(tagTimer);
		if (expandTimer !== 0) window.clearTimeout(expandTimer);
		domObserver?.disconnect();
		if (attrObserver !== null) attrObserver.disconnect();
		document.removeEventListener("pointerdown", onPointerDown, true);
		window.removeEventListener("pointermove", onPointerMove, true);
		window.removeEventListener("pointerup", onPointerUp, true);
		window.removeEventListener("pointercancel", onPointerCancel, true);
		document.removeEventListener("click", onClick, true);
		window.removeEventListener("keydown", onKeyDown, true);
		if (media !== null) media.removeEventListener("change", onMediaChange);
		if (vvUnpin !== null) vvUnpin();
		if (scrim !== null && scrim.isConnected) scrim.remove();
		if (topBar !== null && topBar.isConnected) topBar.remove();
		if (runningSendBtn !== null && runningSendBtn.isConnected) runningSendBtn.remove();
		if (settingsBackBtn !== null && settingsBackBtn.isConnected) settingsBackBtn.remove();
		if (styleTag.isConnected) styleTag.remove();
		if (frame !== null) {
			frame.removeAttribute("data-bmu-frame");
			frame.removeAttribute("data-bmu-sidebar-open");
			frame.removeAttribute("data-bmu-header-open");
			frame.removeAttribute("data-bmu-settings-nav");
			frame.removeAttribute("data-bmu-settings-page");
			frame.style.touchAction = "";
		}
		for (const el of [sidebarCol, headerEl, convRoot]) {
			if (el === null || !el.isConnected) continue;
			el.removeAttribute("data-bmu-sidebar");
			el.removeAttribute("data-bmu-header");
			el.removeAttribute("data-bmu-conversation");
			el.style.transform = "";
			el.style.transition = "";
		}
		// Restore the app's sidebar to its collapsed rail if this plugin expanded it.
		if (isMobile() && frame !== null && !frame.hasAttribute("data-sidebar-collapsed")) {
			try {
				ctx.layout.toggleSidebar();
			} catch {
				/* layout already gone; nothing to restore */
			}
		}
	};
}
//#endregion

//#region dsh-plugin-better-mobile-ui:entry
/** Cordis services this plugin needs (the layout service drives the sidebar expand state). */
const inject = ["layout"];
/** Mount the mobile UI fixes. */
function apply(ctx) {
	ctx.effect(() => mountBetterMobileUI(ctx), "better-mobile-ui: mount");
}

exports.apply = apply;
exports.inject = inject;
return module.exports;
//#endregion
	}
});

//# sourceMappingURL=client.js.map
