import { noReply } from "eve/tools/no_reply";

/**
 * Allows scheduled monitor turns to end quietly without sending a redundant
 * iMessage when the monitored Spoon reports nothing new or actionable.
 */
export default noReply;
