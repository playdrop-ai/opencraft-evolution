package ai.playdrop.check;

import android.app.Activity;
import android.os.Bundle;
import android.webkit.*;
import java.io.*;

public final class Game extends Activity {
    WebView page;
    volatile String status = "launching";

    @Override public void onCreate(Bundle b) {
        super.onCreate(b);
        page = new WebView(this);
        setContentView(page);
        page.getSettings().setJavaScriptEnabled(true);
        page.getSettings().setDomStorageEnabled(true);
        page.setWebChromeClient(new WebChromeClient() {
            @Override public void onReceivedTitle(WebView v, String title) {
                status = title;
                android.util.Log.i("OpenCraft", title);
            }
            @Override public boolean onConsoleMessage(ConsoleMessage msg) {
                if (msg.messageLevel() == ConsoleMessage.MessageLevel.ERROR)
                    android.util.Log.e("OpenCraft", msg.message().substring(0, Math.min(240, msg.message().length())));
                return true;
            }
        });
        page.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest req) {
                String path = req.getUrl().getPath();
                if (!"appassets.androidplatform.net".equals(req.getUrl().getHost()) || path == null || path.contains("..")) return null;
                try {
                    String type = MimeTypeMap.getSingleton().getMimeTypeFromExtension(path.substring(path.lastIndexOf('.') + 1));
                    if (path.endsWith(".js") || path.endsWith(".mjs")) type = "text/javascript";
                    if (path.endsWith(".wasm")) type = "application/wasm";
                    return new WebResourceResponse(type == null ? "application/octet-stream" : type, null,
                        getAssets().open(path.substring(1)));
                } catch (IOException err) {
                    return new WebResourceResponse("text/plain", "utf-8", 404, "Missing", null, new ByteArrayInputStream(new byte[0]));
                }
            }
        });
        page.loadUrl("https://appassets.androidplatform.net/index.html?debug=1&seed=7");
    }
}
