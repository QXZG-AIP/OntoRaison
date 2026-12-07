// Run by /usr/bin/osascript -l JavaScript. AppKit owns the transparent panel
// and desktop positioning; the exact same rendered frames are used on Windows.
ObjC.import('AppKit');
ObjC.bindFunction('getppid', ['int', []]);

function run(args) {
  const dir = args[0];
  const owner = Number(args[1]);
  const app = $.NSApplication.sharedApplication;
  app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
  const sizes = [
    { title: '大', width: 216, height: 136 },
    { title: '中', width: 162, height: 102 },
    { title: '小', width: 108, height: 68 },
  ];
  const defaults = $.NSUserDefaults.standardUserDefaults;
  const sizeKey = 'OntoRaisonFaceSize';
  const initial = sizes[defaults.integerForKey(sizeKey)] || sizes[0];
  const bounds = $.NSScreen.mainScreen.visibleFrame;
  const rect = $.NSMakeRect(bounds.origin.x + bounds.size.width - initial.width - 30,
    bounds.origin.y + 25, initial.width, initial.height);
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
  panel.collectionBehavior = $.NSWindowCollectionBehaviorCanJoinAllSpaces;
  panel.setFrameAutosaveName('OntoRaisonFace');
  // Either image view can receive the click while the face is changing.
  ObjC.registerSubclass({
    name: 'RaisonFaceView',
    superclass: 'NSImageView',
    methods: {
      'acceptsFirstMouse:': {
        types: ['bool', ['id']],
        implementation: function () { return true; },
      },
      'mouseDown:': {
        types: ['void', ['id']],
        implementation: function (event) { panel.performWindowDragWithEvent(event); },
      },
    },
  });
  const image = $.RaisonFaceView.alloc.initWithFrame(panel.contentView.bounds);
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
  const veil = $.RaisonFaceView.alloc.initWithFrame(image.bounds);
  veil.autoresizingMask = $.NSViewWidthSizable | $.NSViewHeightSizable;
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
  const sizeMenu = $.NSMenu.alloc.initWithTitle('尺寸');
  function applySize(size) {
    const frame = panel.frame;
    if (frame.size.width !== size.width || frame.size.height !== size.height) {
      const screen = panel.screen;
      const area = screen.isNil() ? bounds : screen.visibleFrame;
      const x = frame.origin.x + (frame.size.width - size.width) / 2;
      const y = frame.origin.y + (frame.size.height - size.height) / 2;
      panel.setFrameDisplay($.NSMakeRect(
        Math.max(area.origin.x, Math.min(x, area.origin.x + area.size.width - size.width)),
        Math.max(area.origin.y, Math.min(y, area.origin.y + area.size.height - size.height)),
        size.width, size.height,
      ), true);
    }
    sizes.forEach((option, i) => { sizeMenu.itemAtIndex(i).state = option === size ? 1 : 0; });
  }
  // Keep acknowledging frames while AppKit is tracking the context menu.
  function startTimer(interval, selector) {
    const timer = $.NSTimer.timerWithTimeIntervalTargetSelectorUserInfoRepeats(interval, controller, selector, null, true);
    $.NSRunLoop.mainRunLoop.addTimerForMode(timer, $.NSRunLoopCommonModes);
  }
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
              startTimer(1 / 60, 'animate:');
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
      'chooseSize:': {
        types: ['void', ['id']],
        implementation: function (item) {
          applySize(sizes[item.tag]);
          defaults.setIntegerForKey(item.tag, sizeKey);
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
  const sizeItem = menu.addItemWithTitleActionKeyEquivalent('尺寸', 'submenuAction:', '');
  sizeItem.submenu = sizeMenu;
  sizes.forEach((size, index) => {
    const option = sizeMenu.addItemWithTitleActionKeyEquivalent(size.title, 'chooseSize:', '');
    option.tag = index;
    option.target = controller;
  });
  applySize(initial);
  menu.addItem($.NSMenuItem.separatorItem);
  const item = menu.addItemWithTitleActionKeyEquivalent('关闭 Raison', 'dismiss:', '');
  item.target = controller;
  image.menu = menu;
  veil.menu = menu;
  startTimer(0.12, 'tick:');
  app.run;
}
