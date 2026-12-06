// Run by /usr/bin/osascript -l JavaScript. AppKit owns the transparent panel
// and desktop positioning; the exact same rendered frames are used on Windows.
ObjC.import('AppKit');
ObjC.bindFunction('getppid', ['int', []]);

function run(args) {
  const dir = args[0];
  const owner = Number(args[1]);
  const app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
  const bounds = $.NSScreen.mainScreen.visibleFrame;
  const rect = $.NSMakeRect(bounds.origin.x + bounds.size.width - 246, bounds.origin.y + 25, 216, 136);
  const panel = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer(
    rect,
    $.NSWindowStyleMaskBorderless | $.NSWindowStyleMaskNonactivatingPanel,
    $.NSBackingStoreBuffered,
    false,
  );
  panel.opaque = false;
  panel.backgroundColor = $.NSColor.clearColor;
  panel.hasShadow = false;
  panel.level = $.NSFloatingWindowLevel;
  panel.hidesOnDeactivate = false;
  panel.movableByWindowBackground = true;
  panel.collectionBehavior = $.NSWindowCollectionBehaviorCanJoinAllSpaces;
  panel.setFrameAutosaveName('OntoRaisonFace');
  const image = $.NSImageView.alloc.initWithFrame($.NSMakeRect(0, 0, 216, 136));
  image.imageScaling = $.NSImageScaleAxesIndependently;
  panel.contentView = image;
  function bitmap(file) {
    return $.NSImage.alloc.initWithData($.NSData.dataWithContentsOfFile(dir + '/' + file));
  }
  function emit(line) {
    $.NSFileHandle.fileHandleWithStandardOutput.writeData(
      $(line + '\n').dataUsingEncoding($.NSUTF8StringEncoding),
    );
  }
  const blink = bitmap('blink.png');
  const veil = $.NSImageView.alloc.initWithFrame(image.bounds);
  veil.imageScaling = $.NSImageScaleAxesIndependently;
  veil.image = bitmap('glass.png');
  veil.hidden = true;
  image.addSubview(veil);
  let current,
    idle = false,
    closed = false,
    transition = null,
    stamp = -1;
  const manifest = dir + '/state.json';
  function completeFrame(state) {
    image.image = current;
    veil.hidden = true;
    transition = null;
    panel.displayIfNeeded;
    if (panel.isVisible) emit('shown ' + state.revision);
  }
  ObjC.registerSubclass({
    name: 'RaisonPanelController',
    methods: {
      'animate:': {
        types: ['void', ['id']],
        implementation: function (timer) {
          const { state, started, outMs } = transition;
          const elapsed = $.NSProcessInfo.processInfo.systemUptime * 1000 - started;
          if (elapsed >= outMs + state.fadeInMs || $.NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion) {
            timer.invalidate;
            completeFrame(state);
            return;
          }
          let t;
          if (elapsed < outMs) {
            t = elapsed / outMs;
          } else {
            image.image = current;
            t = 1 - (elapsed - outMs) / state.fadeInMs;
          }
          veil.alphaValue = t * t * (3 - 2 * t);
        },
      },
      'tick:': {
        types: ['void', ['id']],
        implementation: function () {
          if ($.getppid() !== owner) {
            app.terminate(null);
            return;
          }
          if (transition) return;
          const attrs = $.NSFileManager.defaultManager.attributesOfItemAtPathError(manifest, null);
          if (!attrs || attrs.isNil()) return;
          const modified = attrs.fileModificationDate.timeIntervalSince1970;
          if (modified !== stamp) {
            const contents = $.NSString.stringWithContentsOfFileEncodingError(
              manifest,
              $.NSUTF8StringEncoding,
              null,
            );
            if (contents.isNil()) return;
            const state = JSON.parse(ObjC.unwrap(contents));
            current = bitmap(state.image);
            if (current.isNil()) return;
            idle = state.idle;
            closed = false;
            const first = !panel.isVisible;
            veil.alphaValue = first ? 1 : 0;
            veil.hidden = false;
            if (first) {
              image.image = current;
              panel.orderFrontRegardless;
            }
            stamp = modified;
            if ($.NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion) {
              completeFrame(state);
            } else {
              transition = {
                state, started: $.NSProcessInfo.processInfo.systemUptime * 1000,
                outMs: first ? 0 : state.fadeOutMs,
              };
              $.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(1 / 60, controller, 'animate:', null, true);
            }
            return;
          }
          const shut =
            idle &&
            !$.NSWorkspace.sharedWorkspace.accessibilityDisplayShouldReduceMotion &&
            Date.now() % 7400 >= 7240;
          if (shut !== closed) image.image = shut ? blink : current;
          closed = shut;
        },
      },
      'dismiss:': {
        types: ['void', ['id']],
        implementation: function () {
          emit('dismiss');
          app.terminate(null);
        },
      },
    },
  });
  const controller = $.RaisonPanelController.alloc.init;
  const menu = $.NSMenu.alloc.init;
  const item = menu.addItemWithTitleActionKeyEquivalent('关闭 Raison', 'dismiss:', '');
  item.target = controller;
  image.menu = menu;
  veil.menu = menu;
  $.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(0.12, controller, 'tick:', null, true);
  app.run;
}
