import { createContext, useContext } from 'react';

// Scoped to the coach workspace; Student Home, profile and chat keep their own presentation.
const WorkspacePresentationContext = createContext(false);
export const WorkspacePresentationProvider = WorkspacePresentationContext.Provider;
export function useWorkspacePresentation() { return useContext(WorkspacePresentationContext); }
