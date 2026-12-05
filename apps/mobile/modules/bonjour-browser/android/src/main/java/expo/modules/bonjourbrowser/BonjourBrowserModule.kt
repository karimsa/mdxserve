package expo.modules.bonjourbrowser

import android.content.Context
import android.content.pm.PackageManager
import android.net.nsd.NsdManager
import android.net.nsd.NsdServiceInfo
import android.os.Build
import android.os.Handler
import android.os.Looper
import androidx.annotation.RequiresApi
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONArray
import org.json.JSONObject
import java.net.Inet4Address
import java.net.InetAddress
import java.net.URI
import java.util.ArrayDeque
import java.util.concurrent.Executor

/**
 * Browses for one DNS-SD service type on the local network with Android's `NsdManager`, the
 * same contract as ios/BonjourBrowserModule.swift: `start(type)`, `stop()`, and the events
 * `onServices` (`{ services }`, the whole current list as JSON `[{ name, txt }]`, so a withdrawn
 * server disappears) and `onState` (`{ state, message, code }`, `state` one of `browsing`,
 * `denied`, `failed`). Android finds a service without its TXT record, which holds the server's
 * addresses, so each one is resolved: kept up to date with `registerServiceInfoCallback` on
 * Android 14 and later, resolved once, one at a time, before (a failed resolve is tried again
 * twice, then forgotten until Android finds the service again). A service is listed once its TXT
 * record is known, and stays listed while any network still has it: Android finds and loses a
 * service once per network it is seen on. Android does not resolve `.local` names for an app's own connections, so the
 * `lan` origin a server advertises (`http://mdxserve-<id8>.local:<port>`) has its host replaced
 * with the IPv4 address the resolve found, which src/discovery/found.ts accepts only when it is
 * private; the server's id is checked as before. The system's own mDNS daemon does the
 * multicast, so no multicast lock is taken. Everything runs on the main thread; a callback from a browse that has been stopped is
 * ignored.
 */
class BonjourBrowserModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private val mainExecutor = Executor { command -> main.post(command) }
  private var browse: Browse? = null

  private val nsd: NsdManager?
    get() = appContext.reactContext?.getSystemService(Context.NSD_SERVICE) as NsdManager?

  override fun definition() = ModuleDefinition {
    Name("BonjourBrowser")

    Events("onServices", "onState")

    Function("start") { type: String ->
      main.post { start(type) }
    }

    Function("stop") {
      main.post { stop() }
    }

    OnDestroy {
      main.post { stop() }
    }
  }

  private fun start(type: String) {
    stop()
    val manager = nsd
    if (manager == null) {
      sendState("failed", "The network service is not available.", 0)
      return
    }
    val next = Browse(manager)
    browse = next
    next.start(type)
  }

  private fun stop() {
    browse?.stop()
    browse = null
  }

  /**
   * Whether the reader turned off local network access (Settings, Nearby devices), which Android
   * 17 and later ask for as `ACCESS_LOCAL_NETWORK`. A build that targets an earlier Android has it
   * without asking, so discovery fails for this reason only when the reader refused it.
   */
  private fun localNetworkRefused(): Boolean {
    if (Build.VERSION.SDK_INT < ANDROID_17) return false
    val context = appContext.reactContext ?: return false
    return context.checkSelfPermission(LOCAL_NETWORK) != PackageManager.PERMISSION_GRANTED
  }

  private fun sendState(state: String, message: String, code: Int) {
    sendEvent("onState", mapOf("state" to state, "message" to message, "code" to code))
  }

  /** One browse, from `start` to `stop`: its listener, the services found and their TXT records. */
  private inner class Browse(private val manager: NsdManager) {
    private var stopped = false

    /** Whether `discoverServices` took the listener, so `stop` must give it back. */
    private var requested = false

    /** Each service found, by its instance name, and its TXT record once resolved. */
    private val found = LinkedHashMap<String, Map<String, String>?>()

    /** Each service found, by its instance name: what each network it is seen on reported. */
    private val seen = HashMap<String, LinkedHashMap<Any?, NsdServiceInfo>>()

    /**
     * Android 14 and later: the callback that keeps each service's TXT record current, and the
     * network it follows the service on.
     */
    private val infoCallbacks = HashMap<String, Pair<NsdManager.ServiceInfoCallback, Any?>>()

    /** Before Android 14: services waiting for their one resolve, and whether one is running. */
    private val waiting = ArrayDeque<NsdServiceInfo>()
    private var resolving = false

    /** Before Android 14: the failed resolves of each service so far, and its retry waiting to run. */
    private val failures = HashMap<String, Int>()
    private val retries = HashMap<String, Runnable>()

    private val listener = object : NsdManager.DiscoveryListener {
      override fun onDiscoveryStarted(serviceType: String) = onMain {
        sendState("browsing", "", 0)
        sendServices()
      }

      override fun onStartDiscoveryFailed(serviceType: String, errorCode: Int) = onMain {
        if (localNetworkRefused()) {
          sendState("denied", "", errorCode)
        } else {
          sendState("failed", "Could not start looking for servers.", errorCode)
        }
      }

      override fun onServiceFound(info: NsdServiceInfo) = onMain { found(info) }

      override fun onServiceLost(info: NsdServiceInfo) = onMain {
        lostOn(info.serviceName, networkOf(info))
      }

      override fun onDiscoveryStopped(serviceType: String) {}

      override fun onStopDiscoveryFailed(serviceType: String, errorCode: Int) {}
    }

    fun start(type: String) {
      try {
        manager.discoverServices(type, NsdManager.PROTOCOL_DNS_SD, listener)
        // Taken now, not when discovery reports it started: a stop before then must still stop it.
        requested = true
      } catch (error: SecurityException) {
        // A build that targets Android 17 without the local network permission granted.
        sendState("denied", "", 0)
      } catch (error: IllegalArgumentException) {
        sendState("failed", error.message ?: "Could not start looking for servers.", 0)
      }
    }

    fun stop() {
      stopped = true
      if (requested) {
        try {
          manager.stopServiceDiscovery(listener)
        } catch (_: IllegalArgumentException) {
          // Already stopped, or discovery failed to start.
        }
      }
      requested = false
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        for ((callback, _) in infoCallbacks.values) unregister(callback)
      }
      infoCallbacks.clear()
      for (retry in retries.values) main.removeCallbacks(retry)
      retries.clear()
      failures.clear()
      waiting.clear()
      seen.clear()
      found.clear()
    }

    private fun onMain(block: () -> Unit) {
      main.post { if (!stopped) block() }
    }

    /** The network a service was seen on: null before Android 13, which does not say. */
    private fun networkOf(info: NsdServiceInfo): Any? =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) info.network else null

    private fun found(info: NsdServiceInfo) {
      val name = info.serviceName
      seen.getOrPut(name) { LinkedHashMap() }[networkOf(info)] = info
      if (found.containsKey(name)) return
      found[name] = null
      learn(info)
    }

    /** Starts finding `info`'s TXT record: followed on Android 14 and later, resolved before. */
    private fun learn(info: NsdServiceInfo) {
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        follow(info)
      } else {
        waiting.add(info)
        resolveNext()
      }
    }

    /**
     * A service gone from one network. It stays listed while another network has it, and its TXT
     * record is then learned again on that one, since the addresses it holds may be the lost
     * network's.
     */
    private fun lostOn(name: String, network: Any?) {
      val networks = seen[name] ?: return
      if (networks.remove(network) == null) return
      val next = networks.values.firstOrNull()
      if (next == null) {
        lost(name)
        return
      }
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        val followed = infoCallbacks[name]
        if (followed != null && followed.second != network) return
        infoCallbacks.remove(name)?.let { unregister(it.first) }
      } else {
        if (waiting.any { it.serviceName == name } || retries.containsKey(name)) return
      }
      learn(next)
    }

    /** A service withdrawn: off the list, and no longer resolved or followed. */
    private fun lost(name: String) {
      found.remove(name)
      seen.remove(name)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        infoCallbacks.remove(name)?.let { unregister(it.first) }
      }
      waiting.removeAll { it.serviceName == name }
      retries.remove(name)?.let { main.removeCallbacks(it) }
      failures.remove(name)
      sendServices()
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private fun follow(info: NsdServiceInfo) {
      val name = info.serviceName
      val network = networkOf(info)
      val callback = object : NsdManager.ServiceInfoCallback {
        override fun onServiceInfoCallbackRegistrationFailed(errorCode: Int) = onMain {
          infoCallbacks.remove(name)
          // Not listed yet: forgotten, so that Android finding it again starts over.
          if (found.containsKey(name) && found[name] == null) {
            found.remove(name)
            seen.remove(name)
          }
        }

        override fun onServiceUpdated(updated: NsdServiceInfo) = onMain {
          if (found.containsKey(name)) {
            found[name] = txtOf(updated)
            sendServices()
          }
        }

        override fun onServiceLost() = onMain { lostOn(name, network) }

        override fun onServiceInfoCallbackUnregistered() {}
      }
      infoCallbacks[name] = callback to network
      try {
        manager.registerServiceInfoCallback(info, mainExecutor, callback)
      } catch (_: IllegalArgumentException) {
        infoCallbacks.remove(name)
      }
    }

    @RequiresApi(Build.VERSION_CODES.UPSIDE_DOWN_CAKE)
    private fun unregister(callback: NsdManager.ServiceInfoCallback) {
      try {
        manager.unregisterServiceInfoCallback(callback)
      } catch (_: IllegalArgumentException) {
        // Its registration had failed.
      }
    }

    /** Before Android 14 a resolve listener takes one service at a time. */
    @Suppress("DEPRECATION")
    private fun resolveNext() {
      if (resolving) return
      val next = waiting.poll() ?: return
      resolving = true
      manager.resolveService(
        next,
        object : NsdManager.ResolveListener {
          override fun onServiceResolved(resolved: NsdServiceInfo) = onMain {
            resolving = false
            failures.remove(resolved.serviceName)
            if (found.containsKey(resolved.serviceName)) {
              found[resolved.serviceName] = txtOf(resolved)
              sendServices()
            }
            resolveNext()
          }

          override fun onResolveFailed(failed: NsdServiceInfo, errorCode: Int) = onMain {
            resolving = false
            retry(next)
            resolveNext()
          }
        },
      )
    }

    /**
     * A resolve that failed is queued again after a short wait, `RESOLVE_RETRIES` times at most:
     * a failure can be passing, or `FAILURE_ALREADY_ACTIVE` while a stopped browse's resolve,
     * which cannot be cancelled before Android 14, is still running. After the last, a service
     * not yet listed is forgotten, so that Android finding it again starts over.
     */
    private fun retry(info: NsdServiceInfo) {
      val name = info.serviceName
      if (!found.containsKey(name) || retries.containsKey(name)) return
      val failed = (failures[name] ?: 0) + 1
      if (failed > RESOLVE_RETRIES) {
        failures.remove(name)
        if (found[name] == null) {
          found.remove(name)
          seen.remove(name)
        }
        return
      }
      failures[name] = failed
      val again = Runnable {
        retries.remove(name)
        if (!stopped && found.containsKey(name)) {
          waiting.add(info)
          resolveNext()
        }
      }
      retries[name] = again
      main.postDelayed(again, RESOLVE_RETRY_DELAY_MS * failed)
    }

    private fun txtOf(info: NsdServiceInfo): Map<String, String> {
      val txt = info.attributes.mapValues { (_, value) -> value?.toString(Charsets.UTF_8) ?: "" }
      val lan = txt["lan"] ?: return txt
      val address = addressesOf(info).firstOrNull { it is Inet4Address } ?: return txt
      return txt + ("lan" to withHost(lan, address.hostAddress ?: return txt))
    }

    @Suppress("DEPRECATION")
    private fun addressesOf(info: NsdServiceInfo): List<InetAddress> =
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
        info.hostAddresses
      } else {
        listOfNotNull(info.host)
      }

    /** `origin` with its `.local` host replaced by `address`; anything else as it was. */
    private fun withHost(origin: String, address: String): String {
      val uri = try {
        URI(origin)
      } catch (_: Exception) {
        return origin
      }
      val host = uri.host ?: return origin
      if (!host.lowercase().endsWith(".local")) return origin
      val port = if (uri.port == -1) "" else ":${uri.port}"
      return "${uri.scheme}://$address$port"
    }

    /** The services whose TXT record is known, as the JSON the JavaScript side reads. */
    private fun sendServices() {
      val services = JSONArray()
      for ((name, txt) in found) {
        if (txt == null) continue
        services.put(JSONObject().put("name", name).put("txt", JSONObject(txt)))
      }
      sendEvent("onServices", mapOf("services" to services.toString()))
    }
  }
}

/** How many times a failed resolve is tried again, and the wait before the first, in ms. */
private const val RESOLVE_RETRIES = 2
private const val RESOLVE_RETRY_DELAY_MS = 1000L

/** Android 17, the first to ask for local network access. */
private const val ANDROID_17 = 37
private const val LOCAL_NETWORK = "android.permission.ACCESS_LOCAL_NETWORK"
