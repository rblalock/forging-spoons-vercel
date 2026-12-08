import { noReply } from "eve/tools/no_reply";

/**
 * Allows scheduled monitor Spoons to stay completely quiet when nothing new or
 * actionable happened, avoiding noisy empty notifications in iMessage.
 */
export default noReply;
