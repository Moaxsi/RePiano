"""Adjust the native Pedalboard editor window on macOS."""
import ctypes as ct


def float_editor():
    objc = ct.CDLL("/usr/lib/libobjc.A.dylib")
    objc.objc_getClass.argtypes = [ct.c_char_p]
    objc.objc_getClass.restype = ct.c_void_p
    objc.sel_registerName.argtypes = [ct.c_char_p]
    objc.sel_registerName.restype = ct.c_void_p
    graphics = ct.CDLL("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics")
    graphics.CGWindowLevelForKey.argtypes = [ct.c_int32]
    graphics.CGWindowLevelForKey.restype = ct.c_int32

    def send(target, selector, result, *args):
        signature = ct.CFUNCTYPE(result, ct.c_void_p, ct.c_void_p, *(type(a) for a in args))
        return signature(("objc_msgSend", objc))(target, objc.sel_registerName(selector), *args)

    app = send(objc.objc_getClass(b"NSApplication"), b"sharedApplication", ct.c_void_p)
    windows = send(app, b"windows", ct.c_void_p)
    for index in range(send(windows, b"count", ct.c_ulong)):
        window = send(windows, b"objectAtIndex:", ct.c_void_p, ct.c_ulong(index))
        title = send(window, b"title", ct.c_void_p)
        if send(title, b"UTF8String", ct.c_char_p) == b"Pedalboard":
            # CGWindowLevelKey.kCGFloatingWindowLevelKey from the macOS SDK.
            level = graphics.CGWindowLevelForKey(5)
            send(window, b"setLevel:", None, ct.c_long(level))
            send(window, b"center", None)
            send(window, b"orderFrontRegardless", None)
            break
