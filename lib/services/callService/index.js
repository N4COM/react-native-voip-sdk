"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.ESTABLISHED = exports.RINGING = exports.CONNECTING = exports.CALL_PROGRESS = exports.HELD = void 0;
const NativePhoneCallKit_1 = __importDefault(require("../NativePhoneCallKit"));
const NotificationService_1 = __importDefault(require("../NotificationService"));
const SipService_1 = __importDefault(require("../SipService"));
const callStore_1 = __importDefault(require("./callStore"));
const react_native_uuid_1 = __importDefault(require("react-native-uuid"));
const react_native_1 = require("react-native");
const react_native_background_timer_1 = __importDefault(require("react-native-background-timer"));
const react_native_webrtc_1 = require("react-native-webrtc");
const eventemitter3_1 = require("eventemitter3");
const sipSessionStore_1 = require("../sipSessionStore");
exports.HELD = 'held';
exports.CALL_PROGRESS = 'call_progress';
exports.CONNECTING = 'connecting';
exports.RINGING = 'ringing';
exports.ESTABLISHED = 'established';
// @ts-ignore TS(7016): the pinned crypto-js fork may or may not ship type declarations
const crypto_js_1 = require("crypto-js");
const prompts_1 = __importDefault(require("../../prompts"));
function standardizeRouteName(route) {
    if (route.toUpperCase() === 'PHONE' ||
        route.toUpperCase() === 'EARPIECE' ||
        route.toUpperCase() === 'RECEIVER') {
        return 'PHONE';
    }
    if (route.toUpperCase().includes('SPEAKER')) {
        return 'SPEAKER';
    }
    if (route.toUpperCase().includes('HEADSET') || route.toUpperCase().includes('HEADPHONES')) {
        return 'HEADSET';
    }
    if (route.toUpperCase().includes('BLUETOOTH')) {
        return 'BLUETOOTH';
    }
    return 'PHONE';
}
const PENDING_INVITE_TIMEOUT_MS = 5000;
const PENDING_SIP_WAKE_TIMEOUT_MS = 20000;
// Longest a push's headless task is kept open while its call rings. Stays under
// Firebase's 60 s headless task timeout so the task always finishes cleanly.
const RING_WAIT_CAP_MS = 50000;
const getNewUuid = () => react_native_uuid_1.default.v4().toString().toLowerCase();
class CallService extends eventemitter3_1.EventEmitter {
    constructor() {
        super();
        // Open push headless tasks by callUUID: calling the value lets the task finish.
        this.ringWaits = new Map();
        this.appState = react_native_1.AppState.currentState;
        // On Android the permission dialog sends the app to 'background'; that is
        // our own dialog, not the user leaving, so SIP must stay up through it.
        this.requestingMicPermission = false;
        this.sipServiceInitFailed = false;
        this.sipStatus = { state: 'idle' };
        this.extraCallData = null;
        this.specialHandleCall = null;
        this.canCall = false;
        this.callStore = new callStore_1.default();
        this.nativePhone = new NativePhoneCallKit_1.default(this);
        this.sipClient = new SipService_1.default(this);
        this.notificationService = new NotificationService_1.default(this);
        this.appStateListener();
    }
    setSdkStrings(prompts) {
        prompts_1.default.setPrompts(prompts);
    }
    async getAudioRecordPermission() {
        return new Promise((resolve, reject) => {
            if (react_native_1.Platform.OS === 'ios') {
                resolve(true);
                return;
            }
            react_native_1.PermissionsAndroid.check(react_native_1.PermissionsAndroid.PERMISSIONS.RECORD_AUDIO).then((hasPermission) => {
                if (hasPermission) {
                    resolve(true);
                    return;
                }
                const prompts = prompts_1.default.getPrompts();
                react_native_1.Alert.alert(prompts.initialPermissions.title, prompts.initialPermissions.body, [
                    { text: prompts.initialPermissions.buttons.cancel, style: 'cancel', onPress: () => resolve(false) },
                    { text: prompts.initialPermissions.buttons.ok, onPress: async () => {
                            const result = await react_native_1.PermissionsAndroid.request(react_native_1.PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
                            if (result !== react_native_1.PermissionsAndroid.RESULTS.GRANTED) {
                                resolve(false);
                                return;
                            }
                            resolve(true);
                            return;
                        } },
                ]);
            });
        });
    }
    // Answering can happen from the lock screen, where no dialog can be shown,
    // so this only checks. iOS 'prompt' is fine: iOS asks by itself when audio starts.
    async hasMicPermission() {
        if (react_native_1.Platform.OS === 'ios') {
            return (await react_native_webrtc_1.permissions.query({ name: 'microphone' })) !== 'denied';
        }
        return react_native_1.PermissionsAndroid.check(react_native_1.PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
    }
    // Checked before every call: Android's ConnectionService silently drops a
    // call started without RECORD_AUDIO. Asks when Android still allows it.
    async requestMicPermission() {
        if (react_native_1.Platform.OS === 'ios') {
            return (await react_native_webrtc_1.permissions.request({ name: 'microphone' })) === true;
        }
        if (await react_native_1.PermissionsAndroid.check(react_native_1.PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) {
            return true;
        }
        this.requestingMicPermission = true;
        try {
            const result = await react_native_1.PermissionsAndroid.request(react_native_1.PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
            return result === react_native_1.PermissionsAndroid.RESULTS.GRANTED;
        }
        finally {
            this.requestingMicPermission = false;
        }
    }
    async start(config) {
        await this.getAudioRecordPermission();
        this.sdkConfig = config;
        // A push token may have arrived before the config was set; flush it now.
        this.notificationService.deliverPushToken();
        this.sipSession = await this.readSipSessionFromHost();
        await this.initiateCallService();
    }
    getSdkConfig() {
        return this.sdkConfig;
    }
    // The host is the source of truth, but it only reaches us through start().
    // A push-woken process has no host config, so it falls back to the session
    // saved by the last start().
    async getSipSession() {
        if (!this.sipSession && this.sdkConfig) {
            this.sipSession = await this.readSipSessionFromHost();
        }
        if (!this.sipSession) {
            this.sipSession = await (0, sipSessionStore_1.loadSipSession)();
        }
        return this.sipSession;
    }
    async readSipSessionFromHost() {
        var _a, _b, _c, _d;
        if (!this.sdkConfig) {
            return undefined;
        }
        try {
            const credentials = await this.sdkConfig.getSipCredentials();
            if (!(0, sipSessionStore_1.isUsableSipCredentials)(credentials)) {
                return undefined;
            }
            const session = {
                credentials,
                contactParams: (_c = (_b = (_a = this.sdkConfig).sipContactParams) === null || _b === void 0 ? void 0 : _b.call(_a)) !== null && _c !== void 0 ? _c : {},
                sipOptions: (_d = this.sdkConfig.sipOptions) !== null && _d !== void 0 ? _d : {},
            };
            await (0, sipSessionStore_1.saveSipSession)(session);
            return session;
        }
        catch (error) {
            console.log('getSipCredentials error', error);
            return undefined;
        }
    }
    emitSdkEvent(name, properties) {
        var _a, _b;
        (_b = (_a = this.sdkConfig) === null || _a === void 0 ? void 0 : _a.onSdkEvent) === null || _b === void 0 ? void 0 : _b.call(_a, { name, properties });
    }
    async initiateCallService() {
        void this.sipClient.registerClient();
        if (react_native_1.Platform.OS === 'android') {
            this.notificationService.registerAndroid();
        }
        await this.nativePhone.init();
    }
    appStateListener() {
        react_native_1.AppState.addEventListener('change', (nextAppState) => {
            if (this.appState.match(/inactive|background/) && nextAppState === 'active') {
                this.sipClient.init();
            }
            if (this.appState.match(/active/) && nextAppState === 'background') {
                this.callStore.callUUIDMap.size === 0 && !this.requestingMicPermission && this.stopCallService();
            }
            this.appState = nextAppState;
        });
    }
    stopCallService() {
        this.sipClient.destroy();
        this.sdkConfig = undefined;
    }
    removeSipCredentials() {
        this.sipClient.destroy();
        this.sipClient.removeCredentials();
        this.sdkConfig = undefined;
        this.sipSession = undefined;
        this.callServiceDeviceId = undefined;
        this.notificationService.forgetDeliveredToken();
        void (0, sipSessionStore_1.clearSipSession)();
    }
    setCallServiceDeviceId(deviceId) {
        this.callServiceDeviceId = deviceId;
    }
    setSipStatus(status) {
        const current = this.sipStatus;
        if (current.state === status.state && current.reason === status.reason && current.detail === status.detail)
            return;
        this.sipStatus = status;
        this.emit('sipStatusChanged', status);
        this.emitSdkEvent('sipStatus', status);
        if (this.pendingOutgoingCall && (status.state === 'failed' || status.state === 'disconnected' || status.state === 'idle')) {
            this.failPendingOutgoingCall(this.pendingOutgoingCall.callUUID);
        }
    }
    clearPendingOutgoingCall() {
        if (this.pendingOutgoingCallTimeout !== undefined) {
            react_native_background_timer_1.default.clearTimeout(this.pendingOutgoingCallTimeout);
        }
        this.pendingOutgoingCall = undefined;
        this.pendingOutgoingCallTimeout = undefined;
    }
    // SIP won't come up for the call waiting on it: give up and say why.
    failPendingOutgoingCall(callUUID) {
        var _a;
        this.clearPendingOutgoingCall();
        (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.reportCallEnded(callUUID, 'Failed', 'local');
        this.emit('callPending', this.pendingCall);
        this.emitCallError({ code: 'SIP_NOT_READY', sipStatus: this.sipStatus });
    }
    emitCallError(error) {
        this.emit('callError', error);
        this.emitSdkEvent('callError', error);
    }
    callScreenDisplayed(callUUID, handle, name) {
        var _a;
        const call = this.callStore.getCallByCallUUID(callUUID);
        if (call) {
            return;
        }
        if (this.pendingCall && this.pendingCall.callUUID === callUUID && this.pendingCallTimeout !== undefined) {
            return;
        }
        if (this.pendingCall && this.pendingCall.callUUID !== callUUID) {
            (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.reportCallEnded(this.pendingCall.callUUID, 'Failed', 'local');
            this.pendingCall = undefined;
            this.emit('callPending', this.pendingCall);
        }
        this.clearPendingCallTimeout();
        this.pendingCall = { callUUID, handle, name, isAnswered: false, callDirection: 'incoming' };
        this.armPendingCallTimeout(callUUID, this.sipClient.isRegistered ? PENDING_INVITE_TIMEOUT_MS : PENDING_SIP_WAKE_TIMEOUT_MS);
        void this.sipClient.registerClient();
    }
    clearPendingCallTimeout() {
        if (this.pendingCallTimeout !== undefined) {
            react_native_background_timer_1.default.clearTimeout(this.pendingCallTimeout);
            this.pendingCallTimeout = undefined;
        }
    }
    armPendingCallTimeout(callUUID, timeoutMs) {
        this.clearPendingCallTimeout();
        this.pendingCallTimeout = react_native_background_timer_1.default.setTimeout(() => {
            var _a;
            this.pendingCallTimeout = undefined;
            if (!this.pendingCall || this.pendingCall.callUUID !== callUUID) {
                return;
            }
            this.emitCallError({ code: 'INCOMING_TIMEOUT', sipStatus: this.sipStatus });
            this.pendingCall = undefined;
            (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.reportCallEnded(callUUID, 'Failed', 'local');
            this.emit('callPending', this.pendingCall);
            this.callCleanUp();
        }, timeoutMs);
    }
    onSipClientReady() {
        this.canCall = true;
        this.sipServiceInitFailed = false;
        this.setSipStatus({ state: 'registered' });
        if (this.pendingCall) {
            this.armPendingCallTimeout(this.pendingCall.callUUID, PENDING_INVITE_TIMEOUT_MS);
        }
        if (this.pendingOutgoingCall) {
            const { handle, callUUID, name } = this.pendingOutgoingCall;
            this.clearPendingOutgoingCall();
            this.startedCall(handle, callUUID, name);
            this.emit('callPending', this.pendingCall);
        }
    }
    onSipClientFailed(reason, detail) {
        this.canCall = false;
        this.sipServiceInitFailed = true;
        this.setSipStatus({ state: 'failed', reason, detail });
        this.emit('sipServiceFailed');
    }
    makeSureUUIDisUUID4(uuid) {
        if (uuid.length === 32 || react_native_1.Platform.OS === 'android') {
            return uuid;
        }
        // Create a deterministic UUID using a hash of the input string
        const hashHex = (0, crypto_js_1.MD5)(uuid).toString();
        const uuid4 = `${hashHex.slice(0, 8)}-${hashHex.slice(8, 12)}-4${hashHex.slice(12, 15)}-a${hashHex.slice(15, 18)}-${hashHex.slice(18, 30)}`;
        return uuid4.toLowerCase();
    }
    onIncomingSipCall(sessionEvent) {
        var _a, _b;
        if (sessionEvent.originator === 'remote' && (!this.canCall || this.callConnectingUUID || this.callStore.callUUIDMap.size > 1)) {
            this.sipClient.endCall(sessionEvent.request.call_id);
            return;
        }
        let callUUID = this.makeSureUUIDisUUID4(sessionEvent.request.call_id);
        let showIncomingCallScreen = true;
        let isAnswered = false;
        let name = sessionEvent.request.from._display_name;
        let handle = sessionEvent.request.from._uri._user;
        if (this.pendingCall && this.pendingCallTimeout && this.pendingCall.callUUID === this.makeSureUUIDisUUID4(sessionEvent.request.call_id)) {
            callUUID = this.pendingCall.callUUID;
            name = this.pendingCall.name;
            isAnswered = this.pendingCall.isAnswered;
            react_native_background_timer_1.default.clearTimeout(this.pendingCallTimeout);
            this.pendingCall = undefined;
            showIncomingCallScreen = false;
            this.pendingCallTimeout = undefined;
        }
        if (this.pendingCall && this.pendingCallTimeout && this.pendingCall.callUUID !== this.makeSureUUIDisUUID4(sessionEvent.request.call_id)) {
            (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.reportCallEnded(this.pendingCall.callUUID, 'Failed', 'local');
            this.pendingCall = undefined;
            react_native_background_timer_1.default.clearTimeout(this.pendingCallTimeout);
            this.pendingCallTimeout = undefined;
            this.emit('callPending', this.pendingCall);
        }
        const newCall = {
            sessionId: sessionEvent.request.call_id,
            callUUID,
            name,
            handle,
            isMuted: false,
            callStatus: 'connecting',
            isHeld: false,
            callDirection: 'incoming',
            callType: 'audio',
            timeStarted: null,
            audioRoute: 'PHONE'
        };
        this.callConnectingUUID = callUUID;
        this.callStore.addCall(newCall);
        this.focusedCallUUID = callUUID;
        this.emit('newCall', newCall);
        isAnswered && this.sipClient.answerCall(sessionEvent.request.call_id);
        showIncomingCallScreen && ((_b = this.nativePhone) === null || _b === void 0 ? void 0 : _b.showIncomingCall(callUUID, handle, name));
    }
    onSipCallFailed(sessionEvent) {
        var _a;
        if (sessionEvent.originator === 'local') {
            return;
        }
        const call = this.callStore.getCallBySessionId(sessionEvent.message.call_id);
        const originator = sessionEvent.originator;
        const cause = sessionEvent.cause;
        if (call) {
            call.endReason = cause;
            (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.reportCallEnded(call.callUUID, cause, originator);
            this.callStore.removeCallBySessionId(sessionEvent.message.call_id);
            this.emit('callEnded', call);
            this.sipClient.removeSession(sessionEvent.message.call_id);
            this.callCleanUp();
        }
    }
    onSipCallEnded(sessionEvent) {
        var _a;
        if (sessionEvent.originator === 'local') {
            return;
        }
        const call = this.callStore.getCallBySessionId(sessionEvent.message.call_id);
        const originator = sessionEvent.originator;
        const cause = sessionEvent.cause;
        if (call) {
            call.endReason = cause;
            (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.reportCallEnded(call.callUUID, cause, originator);
            this.callStore.removeCallBySessionId(sessionEvent.message.call_id);
            this.emit('callEnded', call);
            this.sipClient.removeSession(sessionEvent.message.call_id);
            this.callCleanUp();
        }
    }
    onSipCallConfirmed(session) {
        var _a, _b;
        if (session.originator === 'local') {
            return;
        }
        const call = this.callStore.getCallBySessionId(session.ack.call_id);
        this.callStore.startCallTimer(session.ack.call_id);
        this.callStore.updateCallStatusBySessionId(session.ack.call_id, 'established');
        // Only incoming calls reach here: 'confirmed' fires with
        // originator==='remote' when the remote ACKs a call we answered, and
        // with 'local' when we ACK an outgoing 200 - which the guard above
        // returns on.
        (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.setEstablishedCall((call === null || call === void 0 ? void 0 : call.callUUID) || '', 'incoming');
        this.callConnectingUUID = undefined;
        this.holdOtherCalls(session.ack.call_id);
        this.emit('callUpdated', call);
        // this line seems to be not needed, to be tested
        this.emit('callPending', this.pendingCall);
        (_b = this.nativePhone) === null || _b === void 0 ? void 0 : _b.startInCallManager();
    }
    onSipCallAccepted(sessionEvent) {
        var _a;
        if (sessionEvent.originator === 'local') {
            return;
        }
        const call = this.callStore.getCallBySessionId(sessionEvent.response.call_id);
        this.callStore.startCallTimer(sessionEvent.response.call_id);
        this.callStore.updateCallStatusBySessionId(sessionEvent.response.call_id, 'established');
        this.callConnectingUUID = undefined;
        // Only outgoing calls reach here: 'accepted' fires with
        // originator==='remote' on the remote's 200, and with 'local' when we
        // answer an incoming call - which the guard above returns on.
        (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.setEstablishedCall((call === null || call === void 0 ? void 0 : call.callUUID) || '', 'outgoing');
        this.holdOtherCalls(sessionEvent.response.call_id);
        this.emit('callUpdated', call);
    }
    onSipCallProgress(session) {
        if (session.originator === 'local') {
            return;
        }
        const call = this.callStore.getCallBySessionId(session.response.call_id);
        this.callStore.updateCallStatusBySessionId(session.response.call_id, 'ringing');
        this.emit('callUpdated', call);
    }
    // Android push handler (headless task). The returned promise is the task's
    // lifetime: see waitForRingToEnd.
    onIncomingFcmCall(callUUID, handle, name) {
        var _a;
        (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.showIncomingCall(callUUID, handle, name);
        return this.waitForRingToEnd(callUUID);
    }
    // React Native pauses JS timers while no React screen is in front and no
    // headless task is running. Finishing the push task right away would stall
    // SIP and the caller-name lookup until the user answers, so the task stays
    // open until the app comes to the front, the call ends, or RING_WAIT_CAP_MS.
    // The cap uses BackgroundTimer because JS timers may be paused.
    waitForRingToEnd(callUUID) {
        if (react_native_1.AppState.currentState === 'active') {
            return Promise.resolve();
        }
        // A second push for the same call replaces the earlier wait.
        this.ringEnded(callUUID);
        return new Promise((resolve) => {
            let done = false;
            const finish = () => {
                if (done) {
                    return;
                }
                done = true;
                react_native_background_timer_1.default.clearTimeout(capTimeout);
                appStateSubscription.remove();
                if (this.ringWaits.get(callUUID) === finish) {
                    this.ringWaits.delete(callUUID);
                }
                resolve();
            };
            const capTimeout = react_native_background_timer_1.default.setTimeout(finish, RING_WAIT_CAP_MS);
            const appStateSubscription = react_native_1.AppState.addEventListener('change', (nextAppState) => {
                nextAppState === 'active' && finish();
            });
            this.ringWaits.set(callUUID, finish);
        });
    }
    // Called by the native phone layer whenever a call ends, for any reason.
    ringEnded(callUUID) {
        var _a;
        (_a = this.ringWaits.get(callUUID)) === null || _a === void 0 ? void 0 : _a();
    }
    onSipLocalSessionCreated() {
        var _a;
        (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.startInCallManager();
    }
    startedCall(handle, callUUID, name) {
        var _a, _b, _c;
        name = name || handle;
        if (!this.canCall) {
            // Waits for SIP: placed on 'registered', ended on failed/disconnected/idle.
            this.pendingOutgoingCall = { callUUID, handle, name, isAnswered: false, callDirection: 'outgoing' };
            // Backstop for when SIP reports nothing at all (e.g. the credentials request hangs).
            this.pendingOutgoingCallTimeout = react_native_background_timer_1.default.setTimeout(() => {
                var _a;
                ((_a = this.pendingOutgoingCall) === null || _a === void 0 ? void 0 : _a.callUUID) === callUUID && this.failPendingOutgoingCall(callUUID);
            }, PENDING_SIP_WAKE_TIMEOUT_MS);
            this.emit('callPending', this.pendingOutgoingCall);
            void this.sipClient.registerClient();
            return;
        }
        let extraCallData = ((_a = this.extraCallData) === null || _a === void 0 ? void 0 : _a.callUUID) === callUUID ? this.extraCallData.callData : undefined;
        let sipHandle = ((_b = this.specialHandleCall) === null || _b === void 0 ? void 0 : _b.callUUID) === callUUID ? this.specialHandleCall.handle : handle;
        let session;
        try {
            session = this.sipClient.startCall(sipHandle, extraCallData);
        }
        catch (error) {
            console.log('startCall error', error);
            this.specialHandleCall = null;
            (_c = this.nativePhone) === null || _c === void 0 ? void 0 : _c.reportCallEnded(callUUID, 'Failed', 'local');
            this.emitCallError({ code: error instanceof TypeError ? 'INVALID_NUMBER' : 'UNKNOWN' });
            return;
        }
        const newCall = {
            sessionId: session._request.call_id,
            callUUID,
            name,
            handle,
            isMuted: false,
            callStatus: 'connecting',
            isHeld: false,
            callDirection: 'outgoing',
            callType: 'audio',
            timeStarted: null,
            audioRoute: 'PHONE'
        };
        this.callConnectingUUID = callUUID;
        this.callStore.addCall(newCall);
        this.emit('newCall', newCall);
        this.focusedCallUUID = callUUID;
        this.specialHandleCall = null;
    }
    checkIfStringHandle(handle) {
        if (react_native_1.Platform.OS === 'ios') {
            return false;
        }
        // check if the handle contains only numbers and * and #
        if (/^[0-9*#]+$/.test(handle)) {
            console.log("makeCall not string handle", handle);
            return false;
        }
        console.log("makeCall string handle", handle);
        return true;
    }
    // A new call only when there is no call at all: none in the store, and no
    // incoming call announced by push still waiting for its INVITE.
    canStartCall() {
        return this.callStore.callUUIDMap.size === 0 && !this.pendingCall && !this.pendingOutgoingCall;
    }
    // A second call only next to one call that is established.
    canAddCall() {
        const calls = this.callStore.getAllCalls();
        return calls.length === 1 && calls[0].callStatus === 'established';
    }
    async startCall(handle, name, calldata) {
        if (!this.canStartCall())
            return;
        if (!(await this.requestMicPermission())) {
            this.emitCallError({ code: 'MIC_PERMISSION_DENIED' });
            return;
        }
        if (!this.canStartCall())
            return; // a call arrived while we waited
        this.makeCall(handle, name, calldata);
    }
    addCall(handle, name, calldata) {
        if (!this.canAddCall())
            return;
        this.makeCall(handle, name, calldata);
    }
    makeCall(handle, name, calldata) {
        var _a;
        // connecting/idle: start anyway, startedCall waits for SIP.
        if (this.sipStatus.state === 'failed' || this.sipStatus.state === 'disconnected') {
            this.emitCallError({ code: 'SIP_NOT_READY', sipStatus: this.sipStatus });
            return;
        }
        const callUUID = getNewUuid();
        const isStringHandle = this.checkIfStringHandle(handle);
        if (isStringHandle) {
            this.specialHandleCall = {
                handle,
                callUUID: callUUID
            };
        }
        if (calldata) {
            this.extraCallData = {
                callUUID: callUUID,
                callData: calldata
            };
        }
        else {
            this.extraCallData = null;
        }
        // Hold the calls we already have *before* dialing the new one, so at
        // most one call is ever unheld.
        //
        // Android has been getting this implicitly: starting a second
        // connection makes Telecom call VoiceConnection.onHold() on the first.
        // CallKit has no equivalent, so on iOS both calls stayed unheld all the
        // way through ringing, and the moment the second one was reported
        // connected callservicesd saw two simultaneously connected, unheld
        // calls and committed its own CXEndCallAction to kill one of them.
        //
        // Doing it explicitly on both platforms rather than leaning on
        // Telecom: same code path everywhere, and the intent is stated instead
        // of inherited. Safe to repeat - RTCSession.hold() returns early when
        // the session is already held, and Telecom only asks for a state change
        // it hasn't got.
        //
        // The new call is not in the store yet (its session is created from
        // the native startCall action), so holdOtherCalls() with no session id
        // holds everything currently present. holdOtherCalls() runs again when
        // the new call establishes, so this only moves the hold earlier.
        this.holdOtherCalls();
        (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.startCall(callUUID, handle, name ? name : handle);
    }
    async answeredCall(callUUID) {
        var _a;
        if (!(await this.hasMicPermission())) {
            (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.endCall(callUUID);
            this.emitCallError({ code: 'MIC_PERMISSION_DENIED' });
            return;
        }
        if (this.pendingCall && this.pendingCall.callUUID === callUUID) {
            this.pendingCall.isAnswered = true;
            this.emit('callPending', this.pendingCall);
            return;
        }
        const call = this.callStore.getCallByCallUUID(callUUID);
        if (call) {
            this.sipClient.answerCall(call.sessionId);
            this.emit('callPending', call);
        }
    }
    terminateCall() {
        var _a, _b, _c;
        if (this.pendingOutgoingCall) {
            (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.endCall(this.pendingOutgoingCall.callUUID);
            return;
        }
        if (!this.focusedCallUUID) {
            (_b = this.nativePhone) === null || _b === void 0 ? void 0 : _b.clear();
            return;
        }
        (_c = this.nativePhone) === null || _c === void 0 ? void 0 : _c.endCall(this.focusedCallUUID);
    }
    endCallByUUID(callUUID) {
        var _a;
        // Cancelled while waiting for SIP: nothing was dialled yet.
        if (((_a = this.pendingOutgoingCall) === null || _a === void 0 ? void 0 : _a.callUUID) === callUUID) {
            this.clearPendingOutgoingCall();
            this.emit('callPending', this.pendingCall);
            return;
        }
        if (this.pendingCallTimeout && this.pendingCall && this.pendingCall.callUUID === callUUID) {
            this.pendingCall = undefined;
            react_native_background_timer_1.default.clearTimeout(this.pendingCallTimeout);
            this.pendingCallTimeout = undefined;
            this.emit('callPending', this.pendingCall);
            return;
        }
        const call = this.callStore.getCallByCallUUID(callUUID);
        if (call) {
            // check if the call is established
            if ((call === null || call === void 0 ? void 0 : call.callStatus) === 'established') {
                this.sipClient.endCall(call.sessionId);
            }
            else {
                this.sipClient.endCall(call.sessionId, "Busy Here", 486);
            }
            this.sipClient.removeSession(call.sessionId);
            this.callStore.removeCallByCallUUID(callUUID);
            this.emit('callEnded', call);
            this.callCleanUp();
        }
    }
    preLaunchAnswerCall(callUUID) {
        if (this.pendingCall && this.pendingCall.callUUID === callUUID) {
            this.pendingCall.isAnswered = true;
            this.emit('callPending', this.pendingCall);
            return;
        }
    }
    preLaunchStartCall(_handle, _callUUID, _name) {
        // no-op stub for self-managed test; APP wires contact resolution here
    }
    reportCallError(error) {
        console.warn('callService.reportCallError', error);
    }
    muteCall() {
        var _a;
        if (!this.focusedCallUUID) {
            return;
        }
        const call = this.callStore.getCallByCallUUID(this.focusedCallUUID);
        if (call) {
            const isMuted = call.isMuted;
            (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.muteCall(call.callUUID, !isMuted);
        }
    }
    onCallMuted(isMuted, callUUID) {
        const call = this.callStore.getCallByCallUUID(callUUID);
        if (call) {
            this.sipClient.muteCall(call.sessionId, isMuted);
            this.callStore.updateCallMuteStatus(call.sessionId, isMuted);
            this.emit('callUpdated', call);
        }
    }
    toggleHoldCall() {
        var _a;
        if (!this.focusedCallUUID) {
            return;
        }
        const call = this.callStore.getCallByCallUUID(this.focusedCallUUID);
        if (call) {
            const isHeld = call.isHeld;
            (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.holdCall(call.callUUID, !isHeld);
        }
    }
    onCallHeld(callUUID, isHeld) {
        const call = this.callStore.getCallByCallUUID(callUUID);
        if (call) {
            this.sipClient.holdCall(call.sessionId, isHeld);
            this.callStore.updateCallHoldStatus(call.sessionId, isHeld);
            this.emit('callUpdated', call);
        }
    }
    swapCall() {
        var _a, _b;
        if (!this.focusedCallUUID) {
            return;
        }
        const calls = this.callStore.getAllCalls();
        if (calls.length === 1) {
            return;
        }
        const heldCall = calls.find((call) => call.callUUID !== this.focusedCallUUID && call.isHeld);
        if (heldCall) {
            (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.holdCall(this.focusedCallUUID, true);
            (_b = this.nativePhone) === null || _b === void 0 ? void 0 : _b.holdCall(heldCall.callUUID, false);
            this.focusedCallUUID = heldCall.callUUID;
        }
    }
    attendedTransferCall(originCall, targetCall) {
        this.sipClient.attendedTransferCall(originCall, targetCall);
    }
    blindTransferCall(targetNumber) {
        var _a;
        if (!this.focusedCallUUID) {
            return;
        }
        const sessionId = (_a = this.callStore.getCallByCallUUID(this.focusedCallUUID)) === null || _a === void 0 ? void 0 : _a.sessionId;
        if (sessionId) {
            this.sipClient.blindTransferCall(sessionId, targetNumber);
        }
    }
    sendDTMF(digits, callUUID) {
        if (!this.focusedCallUUID) {
            return;
        }
        const call = this.callStore.getCallByCallUUID(callUUID || this.focusedCallUUID);
        if (call) {
            this.sipClient.sendDTMF(call.sessionId, digits);
        }
    }
    changeAudioRoute(output, callUUID) {
        if (!this.focusedCallUUID) {
            return;
        }
        const call = this.callStore.getCallByCallUUID(callUUID || this.focusedCallUUID);
        if (call) {
            const audioRoute = standardizeRouteName(output);
            this.callStore.updateCallAudioRoute(call.sessionId, audioRoute);
            this.emit('callUpdated', call);
        }
    }
    resetIncomingCallProps() {
    }
    callCleanUp() {
        var _a;
        if (this.callStore.callUUIDMap.size === 0 && this.appState === 'background') {
            this.stopCallService();
        }
        if (this.callConnectingUUID) {
            this.callConnectingUUID = undefined;
        }
        if (this.callStore.callUUIDMap.size === 0) {
            this.focusedCallUUID = undefined;
            (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.stopInCallManager();
            this.emit('callPending', this.pendingCall);
        }
        else {
            const calls = this.callStore.getAllCalls();
            const call = calls.find((call) => call.callStatus === 'established');
            if (call) {
                this.focusedCallUUID = call.callUUID;
            }
        }
    }
    // sessionId omitted = hold every call in the store (used at dial time,
    // before the new call's session exists).
    holdOtherCalls(sessionId) {
        const calls = this.callStore.getAllCalls();
        if (!calls.length)
            return;
        calls.forEach((call) => {
            var _a;
            if (call.sessionId !== sessionId && !call.isHeld) {
                (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.holdCall(call.callUUID, true);
                this.callStore.updateCallHoldStatus(call.sessionId, true);
                this.emit('callUpdated', call);
            }
        });
    }
    async getAudioRoutes() {
        var _a;
        return await ((_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.getAudioRoutes());
    }
    async setAudioRoute(route) {
        var _a;
        if (!this.focusedCallUUID) {
            return;
        }
        await ((_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.setAudioRoute(route, this.focusedCallUUID));
    }
    updateCallInfo(callUUID, info) {
        var _a;
        this.callStore.updateCallInfo(callUUID, info);
        const call = this.callStore.getCallByCallUUID(callUUID);
        if (call) {
            (_a = this.nativePhone) === null || _a === void 0 ? void 0 : _a.updateDisplay(callUUID, info, call.handle);
            this.emit('callUpdated', this.callStore.getCallByCallUUID(callUUID));
        }
    }
}
const callServiceInstance = new CallService();
exports.default = callServiceInstance;
