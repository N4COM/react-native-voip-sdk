import CallServiceProvider from "./providers/CallServiceProvider";
import { useCallService } from "./providers/CallServiceProvider";
import backgroundMessageHandler from "./backgroundProcess/remoteMessage";

export default CallServiceProvider;
export { useCallService };
export { backgroundMessageHandler };
export type {
    SipCredentials,
    PushTokenInfo,
    SdkEvent,
    SipOptions,
    VoipSdkConfig,
} from "./types/config";
export type {
    Call,
    PendingCall,
    CallStatus,
    AudioRoute,
    AudioRouteOption,
    SipStatus,
    SipState,
    SipFailReason,
    CallError,
    CallErrorCode,
} from "./services/callService";
export type { PromptsType, IncomingCallScreenPrompts } from "./prompts";
