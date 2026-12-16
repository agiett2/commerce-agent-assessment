/** Part of the contract with the admin UI. Keep this file free of runtime code. */

export interface IChange {
  field: string;
  from: string;
  to: string;
}

/** A change the agent wants to make. Nothing is written until the administrator approves it. */
export interface IProposal {
  id: string;
  title: string;
  /** Facts that help the administrator notice that the wrong record was picked. */
  context?: string;
  changes: IChange[];
  warnings: string[];
}
