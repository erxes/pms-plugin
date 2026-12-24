/** Core's roles that work in every property and hear what nobody else is named for. */
export const MANAGERS = ['owner', 'admin'] as const;

/** Whether core's role `role` is an owner's or an admin's: one PMS never limits. */
export const isManager = (role: string) => MANAGERS.some((manager) => manager === role);
