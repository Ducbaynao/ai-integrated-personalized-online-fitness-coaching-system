import { createContext, useContext } from 'react';

// Scoped to the coach workspace; Student Home, profile and chat keep their own presentation.
const WorkspacePresentationContext = createContext(false);
export const WorkspacePresentationProvider = WorkspacePresentationContext.Provider;
export function useWorkspacePresentation() { return useContext(WorkspacePresentationContext); }

const WorkspaceNavigationContext = createContext(false);
export const WorkspaceNavigationProvider = WorkspaceNavigationContext.Provider;
/** Shared screens can keep their own navigation/insets when used outside a coach stack. */
export function useWorkspaceNavigation() { return useContext(WorkspaceNavigationContext); }
