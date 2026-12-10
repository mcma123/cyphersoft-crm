import type { Tool, ToolSet } from "ai";
import {
  createLeadTool,
  getActivityTool,
  getCalendarTool,
  getOverviewTool,
  getRecordTool,
  listRecordsTool,
  searchCrmTool,
  createTaskTool,
  getHelpArticleTool,
  getLeadTool,
  scheduleMeetingTool,
  searchLeadsTool,
  searchTasksTool,
  showChartTool,
  showMeTool,
  updateLeadTool,
  updateTaskTool,
} from "./toolDefs";
import {
  changeAutomationStatusTool,
  listChatChannelsTool,
  readChatTool,
  sendChatMessageTool,
  getAutomationTool,
  getConversationTool,
  getSocialPostTool,
  leadHunterCountTool,
  leadHunterImportTool,
  leadHunterSearchTool,
  leadHunterSearchesTool,
  listAutomationsTool,
  listSocialTool,
  publishSocialPostTool,
  saveAutomationTool,
  saveSocialPostTool,
  searchConversationsTool,
  updateConversationTool,
} from "./moduleToolDefs";
import { allowedAssistantTools, type AssistantToolName } from "./toolPolicy.lib";

/**
 * Every assistant tool, by name. A tool is only handed to the model when toolPolicy.lib.ts allows it
 * for the user's role (first guard); its server function re-checks permission (second guard).
 */
const TOOL_REGISTRY: Partial<Record<AssistantToolName, Tool>> = {
  search_leads: searchLeadsTool,
  get_lead: getLeadTool,
  create_lead: createLeadTool,
  update_lead: updateLeadTool,
  search_tasks: searchTasksTool,
  create_task: createTaskTool,
  update_task: updateTaskTool,
  schedule_meeting: scheduleMeetingTool,
  get_calendar: getCalendarTool,
  search_crm: searchCrmTool,
  list_records: listRecordsTool,
  get_record: getRecordTool,
  get_overview: getOverviewTool,
  get_activity: getActivityTool,
  show_chart: showChartTool,
  get_help_article: getHelpArticleTool,
  show_me: showMeTool,
  lead_hunter_searches: leadHunterSearchesTool,
  lead_hunter_count: leadHunterCountTool,
  lead_hunter_search: leadHunterSearchTool,
  lead_hunter_import: leadHunterImportTool,
  search_conversations: searchConversationsTool,
  get_conversation: getConversationTool,
  update_conversation: updateConversationTool,
  list_social: listSocialTool,
  get_social_post: getSocialPostTool,
  save_social_post: saveSocialPostTool,
  publish_social_post: publishSocialPostTool,
  list_automations: listAutomationsTool,
  get_automation: getAutomationTool,
  save_automation: saveAutomationTool,
  change_automation_status: changeAutomationStatusTool,
  list_chat_channels: listChatChannelsTool,
  read_chat: readChatTool,
  send_chat_message: sendChatMessageTool,
};

/** The tools for one reply, filtered to the caller's role. */
export function assistantToolsFor(profileKey: string): ToolSet {
  const tools: ToolSet = {};
  for (const name of allowedAssistantTools(profileKey)) {
    const tool = TOOL_REGISTRY[name];
    if (tool) tools[name] = tool;
  }
  return tools;
}
