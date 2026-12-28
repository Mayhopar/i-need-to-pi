// A WebKit window (Safari's engine, which Pi's Mac app shows its page in) worked from stdin, a JSON a line: presses, keys,
// scrolls and pinches go to the web view as AppKit's own events. Each line is answered by one on stdout. See webkit.e2e.ts.

import AppKit
import WebKit

/// A pinch, which AppKit has no way to make: an event that says it is one.
final class Pinch: NSEvent {
	var at = NSPoint.zero
	var by: CGFloat = 0
	var step: NSEvent.Phase = []
	var target: NSWindow!
	override var type: NSEvent.EventType { .magnify }
	override var magnification: CGFloat { by }
	override var rotation: Float { 0 }
	override var phase: NSEvent.Phase { step }
	override var momentumPhase: NSEvent.Phase { [] }
	override var locationInWindow: NSPoint { at }
	override var window: NSWindow? { target }
	override var windowNumber: Int { target.windowNumber }
	override var timestamp: TimeInterval { ProcessInfo.processInfo.systemUptime }
	override var modifierFlags: NSEvent.ModifierFlags { [] }
}

/// The buttons WebKit reads as held: it asks AppKit for the mouse's own, not the event.
var held = 0
let isHeld: @convention(block) (AnyObject) -> Int = { _ in held }
method_setImplementation(
	class_getClassMethod(NSEvent.self, #selector(getter: NSEvent.pressedMouseButtons))!, imp_implementationWithBlock(isHeld))

final class App: NSObject, NSApplicationDelegate, WKNavigationDelegate {
	var window: NSWindow!
	var web: WKWebView!

	func answer(_ value: Any) {
		let line = (try? JSONSerialization.data(withJSONObject: ["value": value])) ?? Data("{}".utf8)
		FileHandle.standardOutput.write(line + Data("\n".utf8))
	}

	func applicationDidFinishLaunching(_ notification: Notification) {
		let configuration = WKWebViewConfiguration()
		configuration.websiteDataStore = .nonPersistent()
		let size = NSRect(x: 0, y: 0, width: 1600, height: 960)
		web = WKWebView(frame: size, configuration: configuration)
		web.navigationDelegate = self
		// The window is off the screen, and draws as one that is seen.
		web.setValue(false, forKey: "windowOcclusionDetectionEnabled")
		window = NSWindow(contentRect: size, styleMask: [.titled], backing: .buffered, defer: false)
		window.contentView = web
		window.setFrameOrigin(NSPoint(x: -5000, y: -5000))
		window.orderBack(nil)
		window.makeFirstResponder(web)
		Thread.detachNewThread {
			while let line = readLine() { DispatchQueue.main.async { self.work(line) } }
			DispatchQueue.main.async { NSApp.terminate(nil) }
		}
		answer("ready")
	}

	func work(_ line: String) {
		let ask = try! JSONSerialization.jsonObject(with: Data(line.utf8)) as! [String: Any]
		let number = { (key: String) in ask[key] as? Double ?? 0 }
		let at = NSPoint(x: number("x"), y: Double(web.bounds.height) - number("y"))
		var flags: NSEvent.ModifierFlags = []
		if ask["ctrl"] as? Bool == true { flags.insert(.control) }
		if ask["cmd"] as? Bool == true { flags.insert(.command) }
		let mouse = { (type: NSEvent.EventType) in
			NSEvent.mouseEvent(
				with: type, location: at, modifierFlags: flags, timestamp: ProcessInfo.processInfo.systemUptime,
				windowNumber: self.window.windowNumber, context: nil, eventNumber: 0, clickCount: Int(number("count")),
				pressure: type == .leftMouseUp ? 0 : 1)!
		}
		switch ask["do"] as! String {
		case "open":
			web.load(URLRequest(url: URL(string: ask["url"] as! String)!))
			return
		case "run":
			web.callAsyncJavaScript(ask["code"] as! String, arguments: [:], in: nil, in: .page) { result in
				switch result {
				case .success(let value): self.answer(value)
				case .failure(let error): self.answer(["error": "\((error as NSError).userInfo)"])
				}
			}
			return
		case "shot":
			web.takeSnapshot(with: nil) { image, _ in
				let bitmap = image?.tiffRepresentation.flatMap(NSBitmapImageRep.init(data:))
				try? bitmap?.representation(using: .png, properties: [:])?.write(to: URL(fileURLWithPath: ask["path"] as! String))
				self.answer(true)
			}
			return
		case "move": web.mouseMoved(with: mouse(.mouseMoved))
		case "down":
			held = 1
			web.mouseDown(with: mouse(.leftMouseDown))
		case "drag": web.mouseDragged(with: mouse(.leftMouseDragged))
		case "up":
			held = 0
			web.mouseUp(with: mouse(.leftMouseUp))
		case "key":
			for type in [NSEvent.EventType.keyDown, .keyUp] {
				let key = NSEvent.keyEvent(
					with: type, location: at, modifierFlags: flags, timestamp: ProcessInfo.processInfo.systemUptime,
					windowNumber: window.windowNumber, context: nil, characters: ask["key"] as! String,
					charactersIgnoringModifiers: ask["key"] as! String, isARepeat: false, keyCode: UInt16(number("code")))!
				if type == .keyDown { web.keyDown(with: key) } else { web.keyUp(with: key) }
			}
		case "pinch":
			let pinch = Pinch()
			(pinch.at, pinch.by, pinch.target) = (at, number("by"), window)
			pinch.step = ["began": .began, "changed": .changed, "ended": .ended][ask["phase"] as! String]!
			web.magnify(with: pinch)
		case "scroll":
			let scroll = CGEvent(
				scrollWheelEvent2Source: nil, units: .pixel, wheelCount: 2, wheel1: Int32(number("dy")),
				wheel2: Int32(number("dx")), wheel3: 0)!
			scroll.flags = flags.contains(.control) ? .maskControl : flags.contains(.command) ? .maskCommand : []
			let screen = window.convertPoint(toScreen: at)
			scroll.location = CGPoint(x: screen.x, y: NSScreen.screens[0].frame.height - screen.y)
			web.scrollWheel(with: NSEvent(cgEvent: scroll)!)
		default: return answer(["error": "unknown"])
		}
		answer(true)
	}

	func webView(_ web: WKWebView, didFinish navigation: WKNavigation!) { answer("open") }
	func webView(_ web: WKWebView, didFail navigation: WKNavigation!, withError error: Error) { answer(["error": "\(error)"]) }
	func webView(_ web: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: Error) {
		answer(["error": "\(error)"])
	}
}

let app = NSApplication.shared
let delegate = App()
app.setActivationPolicy(.accessory)
app.delegate = delegate
app.run()
