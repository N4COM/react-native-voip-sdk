"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const react_native_1 = require("react-native");
const react_native_callkeep_1 = __importStar(require("react-native-callkeep"));
const react_native_uuid_1 = __importDefault(require("react-native-uuid"));
const prompts_1 = __importDefault(require("../../prompts"));
const AndroidNativeCallBridge_1 = __importDefault(require("../AndroidNativeCallBridge"));
const react_native_incall_manager_1 = __importDefault(require("react-native-incall-manager"));
// import { DeviceEventEmitter } from 'react-native';
const getNewUuid = () => react_native_uuid_1.default.v4().toString().toLowerCase();
const parseCauseCode = (cause) => {
    switch (cause) {
        case "Canceled":
            return react_native_callkeep_1.CONSTANTS.END_CALL_REASONS.MISSED;
        case "Failed":
            return react_native_callkeep_1.CONSTANTS.END_CALL_REASONS.FAILED;
        case 'Ended':
            return react_native_callkeep_1.CONSTANTS.END_CALL_REASONS.REMOTE_ENDED;
        default:
            return react_native_callkeep_1.CONSTANTS.END_CALL_REASONS.REMOTE_ENDED;
    }
};
class NativePhone {
    constructor(callService) {
        this.callStartingMap = new Map();
        this.isInitialized = false;
        this.initPromise = null;
        this.listenersRegistered = false;
        if (NativePhone.instance) {
            console.log('====================================');
            console.log('NativePhone instance already exists');
            console.log('====================================');
            return NativePhone.instance;
        }
        NativePhone.instance = this;
        this.callService = callService;
        this.androidCallBridge = react_native_1.Platform.OS === 'android'
            ? new AndroidNativeCallBridge_1.default(this.showIncomingCall.bind(this), this.androidEndCallHandler.bind(this), this.androidAnswerCallHandler.bind(this))
            : null;
        void this.init();
    }
    async checkPermissions() {
        const isEnabled = await react_native_callkeep_1.default.checkPhoneAccountEnabled();
        if (!isEnabled) {
            return false;
        }
        return true;
    }
    async init() {
        if (this.isInitialized) {
            return;
        }
        // Callers race: the constructor starts init() and callService.start() may
        // call it again before the first one resolves. Share the in-flight promise,
        // but drop it afterwards so a failed setup can still be retried.
        if (!this.initPromise) {
            this.initPromise = this.setup().finally(() => {
                this.initPromise = null;
            });
        }
        return this.initPromise;
    }
    async setup() {
        const prompts = prompts_1.default.getPrompts();
        try {
            await react_native_callkeep_1.default.setup({
                ios: {
                    appName: 'VoIP App',
                },
                android: {
                    alertTitle: prompts.phoneAccountsPermissions.title,
                    alertDescription: prompts.phoneAccountsPermissions.body,
                    cancelButton: prompts.phoneAccountsPermissions.buttons.cancel,
                    okButton: prompts.phoneAccountsPermissions.buttons.ok,
                    foregroundService: {
                        channelId: 'com.voip.sdk',
                        channelName: 'VoIP calls',
                        notificationTitle: 'VoIP service is running',
                        notificationIcon: 'Path to the resource icon of the notification',
                    },
                    selfManaged: true,
                    additionalPermissions: [],
                },
            });
            react_native_callkeep_1.default.setAvailable(true);
            react_native_callkeep_1.default.canMakeMultipleCalls(false);
            this.registerEventsListeners();
            this.isInitialized = true;
        }
        catch (error) {
            react_native_callkeep_1.default.setAvailable(false);
            react_native_callkeep_1.default.canMakeMultipleCalls(false);
            this.registerEventsListeners();
            console.log('====================================');
            console.log('error in init of NativePhone', error);
            console.log('====================================');
        }
    }
    registerEventsListeners() {
        // RNCallKeep.addEventListener appends without de-duplicating, so a retried
        // setup would otherwise handle every call event twice.
        if (this.listenersRegistered) {
            return;
        }
        this.listenersRegistered = true;
        react_native_callkeep_1.default.addEventListener('didReceiveStartCallAction', (obj) => this.onNativeCallStart(obj));
        react_native_callkeep_1.default.addEventListener('answerCall', ({ callUUID }) => this.onNativeCallAnswer(callUUID));
        react_native_callkeep_1.default.addEventListener('endCall', ({ callUUID }) => this.onNativeCallEnd(callUUID));
        react_native_callkeep_1.default.addEventListener("didLoadWithEvents", (events) => this.onNativeCallLoad(events));
        react_native_callkeep_1.default.addEventListener('didDisplayIncomingCall', (event) => this.onNativeCallDisplay(event));
        react_native_callkeep_1.default.addEventListener('didPerformSetMutedCallAction', ({ muted, callUUID }) => this.onNativeCallMute(muted, callUUID));
        react_native_callkeep_1.default.addEventListener('didToggleHoldCallAction', ({ hold, callUUID }) => this.onNativeCallHold(hold, callUUID));
        if (react_native_1.Platform.OS === 'android') {
            react_native_callkeep_1.default.addEventListener('showIncomingCallUi', ({ handle, callUUID, name }) => this.onNativeAndroidCallShow(handle, callUUID, name));
        }
        react_native_callkeep_1.default.addEventListener("didPerformDTMFAction", (obj) => this.onNativeCallDTMF(obj));
        react_native_callkeep_1.default.addEventListener("didChangeAudioRoute", (obj) => this.onNativeCallAudioRoute(obj));
        // DeviceEventEmitter.addListener('Proximity', function (data) {
        // });
        if (react_native_1.Platform.OS === 'ios') {
            //  NativeModules.InCallManager.addListener('Proximity')             
        }
        this.getInitialEvents();
    }
    removeEventsListeners() {
        this.listenersRegistered = false;
        react_native_callkeep_1.default.removeEventListener('didReceiveStartCallAction');
        react_native_callkeep_1.default.removeEventListener('answerCall');
        react_native_callkeep_1.default.removeEventListener('endCall');
        react_native_callkeep_1.default.removeEventListener('didLoadWithEvents');
        react_native_callkeep_1.default.removeEventListener('didPerformSetMutedCallAction');
        react_native_callkeep_1.default.removeEventListener('didToggleHoldCallAction');
        react_native_callkeep_1.default.removeEventListener('showIncomingCallUi');
        react_native_callkeep_1.default.removeEventListener('didPerformDTMFAction');
        react_native_callkeep_1.default.removeEventListener('didChangeAudioRoute');
    }
    async getInitialEvents() {
        const events = await react_native_callkeep_1.default.getInitialEvents();
    }
    onNativeCallStart(obj) {
        if (!obj.handle) {
            return;
        }
        // if callUUID is not provided, it means the call was initiated by phone app in ios
        if (!obj.callUUID) {
            if (!this.callService.canStartCall()) {
                return;
            }
            const callUUID = getNewUuid();
            react_native_callkeep_1.default.startCall(callUUID, obj.handle, obj.handle, 'number', false);
            return;
        }
        let name = this.callStartingMap.get(obj.callUUID);
        this.callService.startedCall(obj.handle, obj.callUUID, obj.name ? obj.name : name);
        name !== null && name !== void 0 ? name : this.callStartingMap.delete(obj.callUUID);
        this.callService.emitSdkEvent('onNativeCallStart', { callUUID: obj.callUUID, handle: obj.handle, name: obj.name });
    }
    onNativeCallAnswer(callUUID) {
        var _a;
        try {
            this.callService.answeredCall(callUUID);
            if (react_native_1.Platform.OS === 'android') {
                (_a = this.androidCallBridge) === null || _a === void 0 ? void 0 : _a.dismissCall(callUUID);
            }
        }
        catch (error) {
            console.log('error in answering native call', error);
            this.reportCallEnded(callUUID, 'Failed', 'local');
            this.callService.reportCallError(error);
        }
        this.callService.emitSdkEvent('answeredCall', { callUUID: callUUID });
    }
    onNativeCallEnd(callUUID) {
        this.callService.endCallByUUID(callUUID);
        this.callService.ringEnded(callUUID);
        this.callService.emitSdkEvent('onNativeCallEnd', { callUUID: callUUID });
    }
    onNativeCallLoad(events) {
        const eventSummary = {
            count: events.length,
            eventTypes: events.map(ev => ev.name),
            callUUIDs: events
                .map(ev => { var _a; return (_a = ev.data) === null || _a === void 0 ? void 0 : _a.callUUID; })
                .filter(Boolean)
        };
        this.callService.emitSdkEvent('loadedEvents', eventSummary);
        let endedCallsUUID = events.map((ev) => {
            if (ev.name === 'RNCallKeepPerformEndCallAction') {
                return ev.data.callUUID;
            }
            return null;
        });
        events.forEach((element) => {
            switch (element.name) {
                case 'RNCallKeepDidDisplayIncomingCall':
                    if (endedCallsUUID.indexOf(element.data.callUUID) === -1) {
                        this.callService.callScreenDisplayed(element.data.callUUID, element.data.handle, element.data.localizedCallerName);
                    }
                    break;
                case 'RNCallKeepPerformAnswerCallAction':
                    this.callService.preLaunchAnswerCall(element.data.callUUID);
                    break;
                case 'RNCallKeepDidReceiveStartCallAction':
                    this.onNativeCallStart(element.data);
                    break;
                default:
                    break;
            }
        });
    }
    onNativeCallMute(muted, callUUID) {
        this.callService.onCallMuted(muted, callUUID);
    }
    onNativeCallHold(hold, callUUID) {
        this.callService.onCallHeld(callUUID, hold);
    }
    onNativeAndroidCallShow(handle, callUUID, name) {
        var _a, _b, _c, _d;
        if (((_a = this.androidCallBridge) === null || _a === void 0 ? void 0 : _a.incomingCallScreenActive) && ((_c = (_b = this.androidCallBridge) === null || _b === void 0 ? void 0 : _b.incomingCallScreenPayload) === null || _c === void 0 ? void 0 : _c.uuid) !== callUUID) {
            this.reportCallEnded(callUUID, 'Failed', 'local');
            return;
        }
        (_d = this.androidCallBridge) === null || _d === void 0 ? void 0 : _d.showIncomingCallScreen({ uuid: callUUID, callerName: name, callerHandle: handle });
        this.onNativeCallDisplay({ error: null, callUUID, handle, localizedCallerName: name, hasVideo: false, fromPushKit: null, payload: null });
    }
    onNativeCallDTMF(obj) {
        this.callService.sendDTMF(obj.digits, obj.callUUID);
    }
    // KNOWN ISSUE (manualTest item 9, iOS): a route the user picks can be taken
    // back ~1s later with reason 1 NewDeviceAvailable. This is Apple's AirPods
    // automatic switching (audioaccessoryd "Hijack v2") pulling the AirPods off
    // a second Apple device, triggered when the WebRTC audio engine restarts for
    // the new sample rate. It needs another signed-in device nearby with
    // Bluetooth on; with that device's Bluetooth off it does not happen at all.
    // Re-asserting the route once defeats it (the hijack asks once and then sits
    // on a cool-off), but that fix is on hold pending customer reports.
    onNativeCallAudioRoute(obj) {
        this.callService.changeAudioRoute(obj.output, obj === null || obj === void 0 ? void 0 : obj.callUUID);
    }
    onNativeCallDisplay(event) {
        this.callService.callScreenDisplayed(event.callUUID, event.handle, event.localizedCallerName);
        this.callService.emitSdkEvent('callScreenDisplayed', { callUUID: event.callUUID, handle: event.handle, name: event.localizedCallerName });
    }
    // callDirection comes from the call site, not the store: onSipCallAccepted
    // is the outgoing-only path and onSipCallConfirmed the incoming-only one
    // (both guard on originator==='local'), so each already knows which it is.
    setEstablishedCall(callUUID, callDirection) {
        if (!callUUID) {
            return;
        }
        // Android: setActive() - needed for both directions. No-op on iOS.
        react_native_callkeep_1.default.setCurrentCallActive(callUUID);
        // iOS: reportOutgoingCall(connectedAt:), an outgoing-only CallKit API.
        // No-op on Android. An incoming call is already connected as far as
        // CallKit is concerned once the CXAnswerCallAction is fulfilled, so
        // reporting it here would be telling iOS something untrue about a call
        // it created via reportNewIncomingCall.
        if (callDirection === 'outgoing') {
            react_native_callkeep_1.default.reportConnectedOutgoingCallWithUUID(callUUID);
        }
    }
    showIncomingCall(callUUID, handle, name) {
        react_native_callkeep_1.default.displayIncomingCall(callUUID, handle, name || handle);
        // if (Platform.OS==='android') {
        //     this.onNativeCallDisplay({callUUID, handle, localizedCallerName:name, hasVideo:false, fromPushKit:null, payload:null });
        // }
        this.callService.emitSdkEvent('showIncomingCall', { callUUID, handle, name });
    }
    reportCallEnded(callUUID, cause, originator) {
        var _a, _b;
        const causeCode = parseCauseCode(cause);
        react_native_callkeep_1.default.reportEndCallWithUUID(callUUID, causeCode);
        if ((_a = this.androidCallBridge) === null || _a === void 0 ? void 0 : _a.incomingCallScreenActive) {
            (_b = this.androidCallBridge) === null || _b === void 0 ? void 0 : _b.dismissCall(callUUID);
        }
        this.callService.ringEnded(callUUID);
        this.callService.emitSdkEvent('reportCallEnded', { callUUID, cause, originator });
    }
    androidEndCallHandler(payload) {
        var _a;
        react_native_callkeep_1.default.endCall(payload.uuid);
        (_a = this.androidCallBridge) === null || _a === void 0 ? void 0 : _a.dismissCall(payload.uuid);
        this.callService.emitSdkEvent('androidEndCallHandler', { callUUID: payload.uuid });
    }
    androidAnswerCallHandler(payload) {
        var _a, _b;
        react_native_callkeep_1.default.answerIncomingCall(payload.uuid);
        if (payload.isHeadless) {
            (_a = this.androidCallBridge) === null || _a === void 0 ? void 0 : _a.launchApp(payload.uuid, payload.callerName);
        }
        else {
            (_b = this.androidCallBridge) === null || _b === void 0 ? void 0 : _b.backToForeground();
        }
    }
    startInCallManager() {
        // Keeps AVAudioSession pinned to one category/mode/sample-rate for the
        // life of the call. Without it the WebRTC ADM renegotiates the session
        // whenever the hardware rate changes (e.g. 24 kHz Bluetooth HFP ->
        // 48 kHz built-in speaker), and the implicit setCategory that comes with
        // that rebuild clears the transient overrideOutputAudioPort flag - so a
        // switch to Speaker is silently reverted a moment later.
        // See manualTest item 9.
        react_native_incall_manager_1.default.start({ media: 'audio' });
    }
    stopInCallManager() {
        react_native_incall_manager_1.default.stop();
    }
    async setAudioRoute(route, uuid) {
        await react_native_callkeep_1.default.setAudioRoute(uuid, route);
    }
    async getAudioRoutes() {
        // The callkeep fork's typings declare Promise<void>, but the native
        // module resolves with the list of routes.
        const routes = await react_native_callkeep_1.default.getAudioRoutes();
        return routes;
    }
    startCall(callUUID, handle, name) {
        react_native_callkeep_1.default.startCall(callUUID, handle, name, 'number', false);
        react_native_callkeep_1.default.updateDisplay(callUUID, name, handle);
        react_native_callkeep_1.default.reportConnectingOutgoingCallWithUUID(callUUID);
        this.callStartingMap.set(callUUID, name);
        this.callService.emitSdkEvent('startCall', { callUUID, handle, name });
    }
    endCall(callUUID) {
        react_native_callkeep_1.default.endCall(callUUID);
        this.callService.emitSdkEvent('endCall', { callUUID });
    }
    holdCall(callUUID, hold) {
        react_native_callkeep_1.default.setOnHold(callUUID, hold);
    }
    muteCall(callUUID, muted) {
        react_native_callkeep_1.default.setMutedCall(callUUID, muted);
    }
    clear() {
        react_native_callkeep_1.default.endAllCalls();
    }
    updateDisplay(callUUID, name, handle) {
        var _a;
        react_native_callkeep_1.default.updateDisplay(callUUID, name, handle);
        (_a = this.androidCallBridge) === null || _a === void 0 ? void 0 : _a.updateDisplay(callUUID, name, handle);
    }
}
exports.default = NativePhone;
