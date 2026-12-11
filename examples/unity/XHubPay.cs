using System;
using System.Collections;
using System.Runtime.InteropServices;
using AOT;
using UnityEngine;
using UnityEngine.Networking;

namespace XHubExample
{
    [Serializable] public sealed class BuyResult { public string status; public string orderId; public string reason; public bool late_possible; }

    public static class XHubPay
    {
        delegate void SheetCallback(string json);

#if UNITY_WEBGL && !UNITY_EDITOR
        [DllImport("__Internal")] static extern void XHubSheetInit(SheetCallback cb);
        [DllImport("__Internal")] static extern void XHubSheetDeliver(string json);
#else
        static void XHubSheetInit(SheetCallback cb) { }
        static void XHubSheetDeliver(string json) { }
#endif

        [Serializable] sealed class Display { public string title; public string description; }
        [Serializable] sealed class Open { public int v = 1; public string type = "open"; public string productId; public Display display; }
        [Serializable] sealed class RequestBody { public string productId; public string orderId; public string method; }
        [Serializable] sealed class Message { public int v; public string type; public int id; public string action; public RequestBody body; public string orderId; public BuyResult result; }
        [Serializable] sealed class CreateBody { public string productId; }
        [Serializable] sealed class PayBody { public string method; }

        sealed class Runner : MonoBehaviour { }

        static string backend;
        static string token;
        static Runner runner;
        static Action<BuyResult> buying;

        public static void Init(string backendUrl, string playerToken)
        {
            backend = backendUrl.TrimEnd('/');
            token = playerToken;
            if (runner == null)
            {
                var go = new GameObject("XHubPay") { hideFlags = HideFlags.HideAndDontSave };
                UnityEngine.Object.DontDestroyOnLoad(go);
                runner = go.AddComponent<Runner>();
            }
            XHubSheetInit(OnSheetMessage);
        }

        public static void Buy(string productId, string title, string description, Action<BuyResult> done)
        {
            if (buying != null) { done(new BuyResult { status = "busy" }); return; }
            buying = done;
            XHubSheetDeliver(JsonUtility.ToJson(new Open { productId = productId, display = new Display { title = title, description = description } }));
        }

        public static void Close() => XHubSheetDeliver("{\"v\":1,\"type\":\"close\"}");

        public static void Resume() => XHubSheetDeliver("{\"v\":1,\"type\":\"resume\"}");

        [MonoPInvokeCallback(typeof(SheetCallback))]
        static void OnSheetMessage(string json)
        {
            var m = JsonUtility.FromJson<Message>(json);
            if (m == null || m.v != 1) return;
            if (m.type == "closed")
            {
                var done = buying;
                buying = null;
                done?.Invoke(m.result);
            }
            else if (m.type == "request" && m.body != null)
            {
                runner.StartCoroutine(Request(m.id, m.action, m.body));
            }
        }

        static IEnumerator Request(int id, string action, RequestBody b)
        {
            string method = "GET", path, json = null;
            if (action == "create") { method = "POST"; path = "/orders"; json = JsonUtility.ToJson(new CreateBody { productId = b.productId }); }
            else if (action == "pay") { method = "POST"; path = "/orders/" + UnityWebRequest.EscapeURL(b.orderId) + "/pay"; json = JsonUtility.ToJson(new PayBody { method = b.method }); }
            else if (action == "get") { path = "/orders/" + UnityWebRequest.EscapeURL(b.orderId); }
            else yield break;

            using (var req = new UnityWebRequest(backend + path, method))
            {
                req.downloadHandler = new DownloadHandlerBuffer();
                if (json != null)
                {
                    req.uploadHandler = new UploadHandlerRaw(System.Text.Encoding.UTF8.GetBytes(json));
                    req.SetRequestHeader("Content-Type", "application/json");
                }
                req.SetRequestHeader("Authorization", "Bearer " + token);
                req.timeout = 15;
                yield return req.SendWebRequest();
                bool answered = req.result != UnityWebRequest.Result.ConnectionError && req.responseCode != 0;
                string text = answered ? req.downloadHandler.text : "";
                bool ok = req.result == UnityWebRequest.Result.Success;
                XHubSheetDeliver("{\"v\":1,\"type\":\"reply\",\"id\":" + id + ",\"ok\":" + (ok ? "true" : "false") + ",\"status\":" + req.responseCode + ",\"bodyText\":" + Quote(text) + "}");
            }
        }

        static string Quote(string text)
        {
            var sb = new System.Text.StringBuilder("\"");
            foreach (char c in text ?? "")
            {
                if (c == '"' || c == '\\') sb.Append('\\').Append(c);
                else if (c < ' ') sb.Append("\\u").Append(((int)c).ToString("x4"));
                else sb.Append(c);
            }
            return sb.Append('"').ToString();
        }
    }
}
