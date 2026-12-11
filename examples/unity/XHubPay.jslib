mergeInto(LibraryManager.library, {
  XHubSheetInit: function (cb) {
    window.XHubToUnity = function (json) {
      var n = lengthBytesUTF8(json) + 1, buf = _malloc(n);
      stringToUTF8(json, buf, n);
      {{{ makeDynCall('vi', 'cb') }}}(buf);
      _free(buf);
    };
  },
  XHubSheetDeliver: function (ptr) {
    var msg = JSON.parse(UTF8ToString(ptr));
    if (msg.type === 'reply' && typeof msg.bodyText === 'string') {
      try {
        msg.body = JSON.parse(msg.bodyText);
      } catch (e) {
        msg.ok = false;
        msg.body = null;
      }
      delete msg.bodyText;
    }
    if (!window.XHubSheet) {
      if (msg.type === 'open' && window.XHubToUnity) {
        window.XHubToUnity(JSON.stringify({ v: 1, type: 'closed', result: { status: 'failed', reason: 'NOT_MOUNTED' } }));
      }
      return;
    }
    window.XHubSheet.deliver(msg);
  },
});
