import { preloadableScreen } from '@/lib/preloadable-screen';

export const loadOverlays = preloadableScreen(() =>
  import('./overlays').then((module) => ({ default: module.Overlays })),
);

// Share import functions between lazy screens and navigation intent. Each
// optional feature downloads once, without delaying the editor or its shell.
export const loadAnalytics = preloadableScreen(() =>
  import('./event-monitoring').then((module) => ({
    default: module.ManagePosts,
  })),
);
export const loadCenteredCanvas = preloadableScreen(() =>
  import('./centered-canvas').then((module) => ({
    default: module.CenteredCanvas,
  })),
);
export const loadCanvasActions = preloadableScreen(() =>
  import('./canvas-actions').then((module) => ({
    default: module.CanvasActions,
  })),
);
export const loadSettings = preloadableScreen(() =>
  import('./event-settings').then((module) => ({
    default: module.EventStudioSettings,
  })),
);
export const loadPublish = preloadableScreen(() =>
  import('./social-share').then((module) => ({ default: module.PublishPanel })),
);
export const loadAccounts = preloadableScreen(() =>
  import('./social-accounts').then((module) => ({
    default: module.AccountList,
  })),
);

export const loadInbox = preloadableScreen(() =>
  import('./social-inbox').then((module) => ({ default: module.StudioInbox })),
);

export const loadAudience = preloadableScreen(() =>
  import('./social-audience').then((module) => ({
    default: module.StudioAudience,
  })),
);

export const loadOrganizationManager = preloadableScreen(() =>
  import('./organization-manager').then((module) => ({
    default: module.OrganizationManager,
  })),
);
export const loadOrganizationSettings = preloadableScreen(() =>
  import('./organization-manager').then((module) => ({
    default: module.OrganizationSettings,
  })),
);
export const loadTeamDialog = preloadableScreen(() =>
  import('./team-dialog').then((module) => ({ default: module.TeamDialog })),
);
export const loadLocationLibrary = preloadableScreen(() =>
  import('./location-library-dialog').then((module) => ({
    default: module.LocationLibraryDialog,
  })),
);
export const loadSavedPlaces = preloadableScreen(() =>
  import('./location-library-dialog').then((module) => ({
    default: module.SavedPlaces,
  })),
);
export const loadLocationPicker = preloadableScreen(() =>
  import('./location-picker').then((module) => ({
    default: module.LocationPicker,
  })),
);
export const loadCampaignDialog = preloadableScreen(() =>
  import('./campaign-dialog').then((module) => ({
    default: module.CampaignDialog,
  })),
);
export const loadCarouselGroups = preloadableScreen(() =>
  import('./carousel-groups-dialog').then((module) => ({
    default: module.CarouselGroupsDialog,
  })),
);
export const loadEventDetails = preloadableScreen(() =>
  import('./event-details').then((module) => ({
    default: module.EventDetailsScreen,
  })),
);
export const loadEventCopy = preloadableScreen(() =>
  import('./event-copy-dialog').then((module) => ({
    default: module.EventCopyDialog,
  })),
);

export const loadPlan = preloadableScreen(() =>
  import('./event-plan').then((module) => ({
    default: module.EventPlanScreen,
  })),
);
export const loadChat = preloadableScreen(() =>
  import('./event-chat').then((module) => ({ default: module.EventChat })),
);
export const loadGuests = preloadableScreen(() =>
  import('./event-guests').then((module) => ({
    default: module.EventGuestsScreen,
  })),
);
export const loadEventOrders = preloadableScreen(() =>
  import('./event-orders').then((module) => ({ default: module.EventOrders })),
);
export const loadEventTicketing = preloadableScreen(() =>
  import('./event-ticketing').then((module) => ({ default: module.EventTicketing })),
);
export const loadEventFinance = preloadableScreen(() =>
  import('./event-finance').then((module) => ({ default: module.EventFinance })),
);
export const loadRunningActivity = preloadableScreen(() =>
  import('./running-activity').then((module) => ({
    default: module.RunningActivity,
  })),
);
export const loadPublicationReview = preloadableScreen(() =>
  import('./publish-review').then((module) => ({
    default: module.EventPublicationReview,
  })),
);
export const loadCreateEvent = preloadableScreen(() => import('./create-event'));
export const loadCommandPalette = preloadableScreen(() =>
  import('./command-palette').then((module) => ({ default: module.CommandPalette })),
);
