
import { Platform } from "react-native";
import callServiceInstance from "../services/callService";
import messaging from '@react-native-firebase/messaging';

const remoteMessageHandler=async (remoteMessage: any) => {
    
    const {a:additionalData}=await JSON.parse(remoteMessage.data.custom);

    // Resolves when the call no longer needs the headless task (see waitForRingToEnd).
    return callServiceInstance.onIncomingFcmCall(additionalData.uuid,additionalData.handle,additionalData.callerName);

};


const backgroundMessageHandler=async ()=>{
    if (Platform.OS !== 'android') {
        return;
    }
    messaging().setBackgroundMessageHandler(remoteMessageHandler);
}


export default backgroundMessageHandler;