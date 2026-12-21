import { Platform } from "react-native";
import RNCallKeep, { CONSTANTS } from "react-native-callkeep";
import { AudioRouteOption, CallServiceType } from "../callService";
import uuid from 'react-native-uuid';
import promptsInstance from "../../prompts";
import AndroidCallBridge from "../AndroidNativeCallBridge";
import InCallManager from 'react-native-incall-manager';
// import { DeviceEventEmitter } from 'react-native';

const getNewUuid = () => uuid.v4().toString().toLowerCase();

const parseCauseCode=(cause:string)=>{
    switch (cause) {
        case "Canceled":
            return CONSTANTS.END_CALL_REASONS.MISSED;
        case "Failed":
            return CONSTANTS.END_CALL_REASONS.FAILED;
        case 'Ended':
            return CONSTANTS.END_CALL_REASONS.REMOTE_ENDED;
        default:
            return CONSTANTS.END_CALL_REASONS.REMOTE_ENDED
    }
}




class NativePhone{


    private callService!:CallServiceType;
    private static instance:NativePhone;
    private androidCallBridge!: AndroidCallBridge|null;

    private callStartingMap=new Map<string,string>();
    public isInitialized:boolean=false;
    private initPromise:Promise<void>|null=null;
    private listenersRegistered:boolean=false;

    constructor(callService:CallServiceType) {

 
        if (NativePhone.instance) {
            console.log('====================================');
            console.log('NativePhone instance already exists');
            console.log('====================================');
          return NativePhone.instance;
        }

        NativePhone.instance = this;
        this.callService = callService;
        this.androidCallBridge = Platform.OS==='android'
            ? new AndroidCallBridge(
                this.showIncomingCall.bind(this),
                this.androidEndCallHandler.bind(this),
                this.androidAnswerCallHandler.bind(this)
              )
            : null;

        void this.init();

    }

    async checkPermissions(){
        const isEnabled=await RNCallKeep.checkPhoneAccountEnabled();

        if (!isEnabled) {
            return false;
        }
        return true;
    }

    async init(){

        if (this.isInitialized) {
            return;
        }

        // Callers race: the constructor starts init() and callService.start() may
        // call it again before the first one resolves. Share the in-flight promise,
        // but drop it afterwards so a failed setup can still be retried.
        if (!this.initPromise) {
            this.initPromise=this.setup().finally(()=> {
                this.initPromise=null;
            });
        }

        return this.initPromise;
    }

    private async setup(){

        const prompts=promptsInstance.getPrompts()

        try {
            await RNCallKeep.setup({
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
                selfManaged:true,
                additionalPermissions: [],
              },
            });
            RNCallKeep.setAvailable(true);
            RNCallKeep.canMakeMultipleCalls(false);

            this.registerEventsListeners();
            this.isInitialized=true;
        } catch (error) {
            RNCallKeep.setAvailable(false);
            RNCallKeep.canMakeMultipleCalls(false);

            this.registerEventsListeners();
            console.log('====================================');
            console.log('error in init of NativePhone',error);
            console.log('====================================');
          }

    }


    registerEventsListeners(){

        // RNCallKeep.addEventListener appends without de-duplicating, so a retried
        // setup would otherwise handle every call event twice.
        if (this.listenersRegistered) {
            return;
        }
        this.listenersRegistered=true;

        RNCallKeep.addEventListener('didReceiveStartCallAction',(obj)=> this.onNativeCallStart(obj));
        RNCallKeep.addEventListener('answerCall',({callUUID})=>this.onNativeCallAnswer(callUUID));
        RNCallKeep.addEventListener('endCall',({callUUID})=> this.onNativeCallEnd(callUUID));
        RNCallKeep.addEventListener("didLoadWithEvents",(events)=> this.onNativeCallLoad(events));
        RNCallKeep.addEventListener('didDisplayIncomingCall',(event)=> this.onNativeCallDisplay(event));
        RNCallKeep.addEventListener('didPerformSetMutedCallAction',({ muted, callUUID })=> this.onNativeCallMute( muted, callUUID ));
        RNCallKeep.addEventListener('didToggleHoldCallAction',({hold, callUUID })=> this.onNativeCallHold(hold, callUUID ));
        if (Platform.OS==='android') {
            RNCallKeep.addEventListener('showIncomingCallUi',({handle, callUUID, name })=> this.onNativeAndroidCallShow(handle, callUUID, name));
        }
        RNCallKeep.addEventListener("didPerformDTMFAction",(obj)=> this.onNativeCallDTMF(obj));
        RNCallKeep.addEventListener("didChangeAudioRoute",(obj)=> this.onNativeCallAudioRoute(obj));
        // DeviceEventEmitter.addListener('Proximity', function (data) {
            
        // });
        if (Platform.OS==='ios') {
            //  NativeModules.InCallManager.addListener('Proximity')             
        }
        
        this.getInitialEvents()
    }


    removeEventsListeners(){

        this.listenersRegistered=false;

        RNCallKeep.removeEventListener('didReceiveStartCallAction');
        RNCallKeep.removeEventListener('answerCall');
        RNCallKeep.removeEventListener('endCall');
        RNCallKeep.removeEventListener('didLoadWithEvents');
        RNCallKeep.removeEventListener('didPerformSetMutedCallAction');
        RNCallKeep.removeEventListener('didToggleHoldCallAction');
        RNCallKeep.removeEventListener('showIncomingCallUi');
        RNCallKeep.removeEventListener('didPerformDTMFAction');
        RNCallKeep.removeEventListener('didChangeAudioRoute');
    
    }


    async getInitialEvents(){
    
        const events=await RNCallKeep.getInitialEvents();
    
    }

    onNativeCallStart(obj:any){


        if (!obj.handle) {    
            return;
        }

        // if callUUID is not provided, it means the call was initiated by phone app in ios

        if (!obj.callUUID) {

            if (!this.callService.canStartCall()) {
                return;
            }


            const callUUID= getNewUuid();
            RNCallKeep.startCall(callUUID, obj.handle, obj.handle,'number',false);
            return
        }
          
        let name= this.callStartingMap.get(obj.callUUID);  

        this.callService.startedCall(obj.handle,obj.callUUID,obj.name? obj.name:name);
        
        name ?? this.callStartingMap.delete(obj.callUUID);

        this.callService.emitSdkEvent('onNativeCallStart',{callUUID:obj.callUUID, handle:obj.handle, name:obj.name});
    }

    onNativeCallAnswer(callUUID:string){

      try {
            this.callService.answeredCall(callUUID);
            if (Platform.OS==='android') {
                this.androidCallBridge?.dismissCall(callUUID);
            }

      } catch (error) {
            console.log('error in answering native call',error);
            this.reportCallEnded(callUUID,'Failed','local');
            this.callService.reportCallError(error);
      }

      this.callService.emitSdkEvent('answeredCall',{callUUID:callUUID});

    }

    onNativeCallEnd(callUUID:string){
        this.callService.endCallByUUID(callUUID);
        this.callService.ringEnded(callUUID);
        this.callService.emitSdkEvent('onNativeCallEnd',{callUUID:callUUID});
    }

    onNativeCallLoad(events:{name:string,data:any}[]){
        
        const eventSummary = {
            count: events.length,
            eventTypes: events.map(ev => ev.name),
            callUUIDs: events
                .map(ev => ev.data?.callUUID)
                .filter(Boolean)
        };
        
        this.callService.emitSdkEvent('loadedEvents', eventSummary);
    

        let endedCallsUUID= events.map((ev: {name:string,data:any}) => {
          if (ev.name==='RNCallKeepPerformEndCallAction') {
             return ev.data.callUUID; 
          }
          return null
        });
      
      events.forEach((element: {name:string,data:any}) => {

          switch (element.name) {

            
             
              case 'RNCallKeepDidDisplayIncomingCall':
     
                  if (endedCallsUUID.indexOf(element.data.callUUID)=== -1 ) {
                      this.callService.callScreenDisplayed(element.data.callUUID,element.data.handle,element.data.localizedCallerName);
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

    onNativeCallMute(muted:boolean, callUUID:string){
        
        this.callService.onCallMuted(muted,callUUID);
    }

    onNativeCallHold(hold:boolean, callUUID:string){
        
        this.callService.onCallHeld(callUUID,hold);
    }

    onNativeAndroidCallShow(handle:string, callUUID:string, name:string){

        if (this.androidCallBridge?.incomingCallScreenActive && this.androidCallBridge?.incomingCallScreenPayload?.uuid!==callUUID) {  
            this.reportCallEnded(callUUID,'Failed','local');
            return;
        }
        this.androidCallBridge?.showIncomingCallScreen({uuid:callUUID, callerName:name, callerHandle:handle});
        this.onNativeCallDisplay({ error:null, callUUID, handle, localizedCallerName:name, hasVideo:false, fromPushKit:null, payload:null });

    }

    onNativeCallDTMF(obj:{digits:string, callUUID:string}){
        this.callService.sendDTMF(obj.digits,obj.callUUID);
    }

    // KNOWN ISSUE (manualTest item 9, iOS): a route the user picks can be taken
    // back ~1s later with reason 1 NewDeviceAvailable. This is Apple's AirPods
    // automatic switching (audioaccessoryd "Hijack v2") pulling the AirPods off
    // a second Apple device, triggered when the WebRTC audio engine restarts for
    // the new sample rate. It needs another signed-in device nearby with
    // Bluetooth on; with that device's Bluetooth off it does not happen at all.
    // Re-asserting the route once defeats it (the hijack asks once and then sits
    // on a cool-off), but that fix is on hold pending customer reports.
    onNativeCallAudioRoute(obj:{output:string, callUUID?:string,handle?:string,reason?:number}){
        this.callService.changeAudioRoute(obj.output,obj?.callUUID);
      }

    onNativeCallDisplay(event:any){

        this.callService.callScreenDisplayed(event.callUUID,event.handle,event.localizedCallerName);
        this.callService.emitSdkEvent('callScreenDisplayed',{callUUID:event.callUUID, handle:event.handle, name:event.localizedCallerName});
    }  

    // callDirection comes from the call site, not the store: onSipCallAccepted
    // is the outgoing-only path and onSipCallConfirmed the incoming-only one
    // (both guard on originator==='local'), so each already knows which it is.
    setEstablishedCall(callUUID:string, callDirection:'incoming'|'outgoing'){
        if (!callUUID) {
            return;
        }

        // Android: setActive() - needed for both directions. No-op on iOS.
        RNCallKeep.setCurrentCallActive(callUUID);

        // iOS: reportOutgoingCall(connectedAt:), an outgoing-only CallKit API.
        // No-op on Android. An incoming call is already connected as far as
        // CallKit is concerned once the CXAnswerCallAction is fulfilled, so
        // reporting it here would be telling iOS something untrue about a call
        // it created via reportNewIncomingCall.
        if (callDirection==='outgoing') {
            RNCallKeep.reportConnectedOutgoingCallWithUUID(callUUID);
        }
    }

    showIncomingCall(callUUID:string, handle:string, name:string){
        RNCallKeep.displayIncomingCall(callUUID, handle, name || handle);

        // if (Platform.OS==='android') {
  
        //     this.onNativeCallDisplay({callUUID, handle, localizedCallerName:name, hasVideo:false, fromPushKit:null, payload:null });
        // }

        this.callService.emitSdkEvent('showIncomingCall',{callUUID, handle, name});
      
    }  


    reportCallEnded(callUUID:string,cause:string,originator:string){

        const causeCode= parseCauseCode(cause);
        RNCallKeep.reportEndCallWithUUID(callUUID,causeCode);
        if (this.androidCallBridge?.incomingCallScreenActive) {
            this.androidCallBridge?.dismissCall(callUUID);
        }
        this.callService.ringEnded(callUUID);

        this.callService.emitSdkEvent('reportCallEnded',{callUUID, cause, originator});
    }

    androidEndCallHandler(payload:any){
        RNCallKeep.endCall(payload.uuid);
        this.androidCallBridge?.dismissCall(payload.uuid);
        this.callService.emitSdkEvent('androidEndCallHandler',{callUUID:payload.uuid});
    }

    androidAnswerCallHandler(payload:any){

        RNCallKeep.answerIncomingCall(payload.uuid);
        if (payload.isHeadless) {
            this.androidCallBridge?.launchApp(payload.uuid,payload.callerName);
        }else{
            this.androidCallBridge?.backToForeground();
        }

    }

    startInCallManager(){
        // Keeps AVAudioSession pinned to one category/mode/sample-rate for the
        // life of the call. Without it the WebRTC ADM renegotiates the session
        // whenever the hardware rate changes (e.g. 24 kHz Bluetooth HFP ->
        // 48 kHz built-in speaker), and the implicit setCategory that comes with
        // that rebuild clears the transient overrideOutputAudioPort flag - so a
        // switch to Speaker is silently reverted a moment later.
        // See manualTest item 9.
        InCallManager.start({media: 'audio'});
    }

    stopInCallManager(){
        InCallManager.stop();
    }
    
    async setAudioRoute(route:string,uuid:string){
        await RNCallKeep.setAudioRoute(uuid,route);
    }

    async getAudioRoutes():Promise<AudioRouteOption[]>{
        // The callkeep fork's typings declare Promise<void>, but the native
        // module resolves with the list of routes.
        const routes=await RNCallKeep.getAudioRoutes() as unknown as AudioRouteOption[];
        return routes;
    }


    startCall( callUUID:string,handle:string, name:string){

    

        RNCallKeep.startCall(callUUID, handle, name,'number',false);
        RNCallKeep.updateDisplay(callUUID, name, handle);
        RNCallKeep.reportConnectingOutgoingCallWithUUID(callUUID);
        this.callStartingMap.set(callUUID,name);
        this.callService.emitSdkEvent('startCall',{callUUID, handle, name});
    }

    endCall(callUUID:string){
   
        RNCallKeep.endCall(callUUID);
        this.callService.emitSdkEvent('endCall',{callUUID});
    }

    holdCall(callUUID:string,hold:boolean){
     
        RNCallKeep.setOnHold(callUUID,hold);
    
    }


    muteCall(callUUID:string,muted:boolean){
        
        RNCallKeep.setMutedCall(callUUID,muted);
    }

    clear(){

        RNCallKeep.endAllCalls();
    }

    updateDisplay(callUUID:string, name:string, handle:string){
     
        RNCallKeep.updateDisplay(callUUID, name, handle);
        this.androidCallBridge?.updateDisplay(callUUID,name,handle);
    }
}



export default NativePhone;