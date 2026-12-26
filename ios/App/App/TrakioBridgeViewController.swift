import Capacitor

/// Registers Trakio's local plugins (M12) with the bridge.
class TrakioBridgeViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        bridge?.registerPluginInstance(TrakioRunRecorderPlugin())
    }
}
