import { create } from 'zustand';
import {
    applyNodeChanges,
    applyEdgeChanges,
    addEdge,
    type Connection,
    type EdgeChange,
    type NodeChange,
    type Edge
} from 'reactflow';
import type { AppNode, MasterDocument, ChatMessage, Settings, AnalysisConfig } from '../types';
import { db } from './db';

interface AppState {
    nodes: AppNode[];
    edges: Edge[];
    document: MasterDocument | null;
    settings: Settings;
    analysisConfig: AnalysisConfig;
    chats: ChatMessage[]; // Global chat history

    // Actions
    loadInitialData: () => Promise<void>;

    // Node Actions
    addNote: (content: string, tags: string[]) => Promise<void>;
    addNode: (position: { x: number, y: number }) => Promise<void>;
    updateNodeContent: (id: string, content: string) => Promise<void>;
    updateNodeTitle: (id: string, title: string, isManual?: boolean) => Promise<void>;
    onNodesChange: (changes: NodeChange[]) => void;
    onEdgesChange: (changes: EdgeChange[]) => void;
    onConnect: (connection: Connection) => void;
    deleteNode: (id: string) => Promise<void>;
    updateNoteStatus: (id: string, status: 'draft' | 'connected') => Promise<void>;

    // Chat Actions
    addNodeChatMessage: (nodeId: string, msg: ChatMessage) => Promise<void>;
    addChatMessage: (msg: ChatMessage) => Promise<void>; // Global chat

    // Legacy/Shared
    updateDocument: (doc: MasterDocument) => Promise<void>;
    updateSettings: (settings: Partial<Settings>) => Promise<void>;
    setAnalysisConfig: (config: Partial<AnalysisConfig>) => void;
}

export const useStore = create<AppState>((set, get) => ({
    nodes: [],
    edges: [],
    document: null,
    settings: {
        apiKey: '',
        model: 'sonar-pro',
        theme: 'dark',
    },
    analysisConfig: {
        mode: 'summary',
        scope: 'selection',
        includeTags: [],
    },
    chats: [],

    loadInitialData: async () => {
        const nodes = await db.getNodes();
        const edges = await db.getEdges();
        const doc = await db.getDocument();
        const settings = await db.getSettings();

        set({
            nodes,
            edges,
            document: doc || { sections: [], lastUpdated: 0 },
            settings: settings || { apiKey: '', model: 'sonar-pro', theme: 'dark' },
            // Load global chats if we had persistence for it?
            // For now, ephemeral or simplistic load.
            // If we want persistance, we should add db.getChats()
        });
    },

    addNote: async (content, tags) => {
        const newNode: AppNode = {
            id: crypto.randomUUID(),
            type: 'noteNode',
            position: { x: Math.random() * 400, y: Math.random() * 400 },
            data: {
                content,
                tags,
                status: 'draft',
                chatHistory: [],
                createdAt: Date.now(),
                updatedAt: Date.now(),
            },
        };

        await db.saveNode(newNode);
        set({ nodes: [...get().nodes, newNode] });
    },

    addNode: async (position) => {
        const newNode: AppNode = {
            id: crypto.randomUUID(),
            type: 'noteNode', // Custom node type we will create
            position,
            data: {
                content: '',
                tags: [],
                status: 'draft',
                chatHistory: [],
                createdAt: Date.now(),
                updatedAt: Date.now(),
            },
        };

        await db.saveNode(newNode);
        set({ nodes: [...get().nodes, newNode] });
    },

    updateNodeContent: async (id, content) => {
        const nodes = get().nodes.map(node => {
            if (node.id === id) {
                return {
                    ...node,
                    data: { ...node.data, content, updatedAt: Date.now() }
                };
            }
            return node;
        });
        set({ nodes });

        // Persistence: find the updated node and save
        const updatedNode = nodes.find(n => n.id === id);
        if (updatedNode) await db.saveNode(updatedNode);
    },

    updateNodeTitle: async (id, title, isManual = true) => {
        const nodes = get().nodes.map(node => {
            if (node.id === id) {
                return {
                    ...node,
                    data: {
                        ...node.data,
                        title,
                        // If explicitly manual input, set flag. If auto-gen (isManual=false), keep existing flag or set false?
                        // Logic: IF isManual=true, set true. IF isManual=false, keep as is (likely false).
                        // Let's simplified: Always set the flag if provided.
                        isTitleManual: isManual ? true : node.data.isTitleManual,
                        updatedAt: Date.now()
                    }
                };
            }
            return node;
        });
        set({ nodes });

        const updatedNode = nodes.find(n => n.id === id);
        if (updatedNode) await db.saveNode(updatedNode);
    },

    onNodesChange: (changes) => {
        set({
            nodes: applyNodeChanges(changes, get().nodes) as AppNode[],
        });
        // For persistence, we ideally debounce saving or save on specific events.
        // Saving all moved nodes every frame is expensive in IDB.
        // For MVP, we might skip saving position every frame, or simple implementation:
        // Only save if it's a position change end (using local state in component) or just simple impl now.
        // Let's defer strict position persistence optimization for verification phase.
    },

    onEdgesChange: (changes) => {
        set({
            edges: applyEdgeChanges(changes, get().edges),
        });
    },

    onConnect: (connection) => {
        const edges = addEdge(connection, get().edges);
        set({ edges });
        db.saveEdges(edges); // Save all edges (simplified)
    },

    deleteNode: async (id) => {
        const nodes = get().nodes.filter(n => n.id !== id);
        const edges = get().edges.filter(e => e.source !== id && e.target !== id);
        set({ nodes, edges });

        // Persistence
        await db.deleteNode(id);
    },

    updateNoteStatus: async (id, status) => {
        const nodes = get().nodes.map(node => {
            if (node.id === id) {
                return { ...node, data: { ...node.data, status, updatedAt: Date.now() } };
            }
            return node;
        });
        set({ nodes });
        const updated = nodes.find(n => n.id === id);
        if (updated) await db.saveNode(updated);
    },

    addNodeChatMessage: async (nodeId, msg) => {
        const nodes = get().nodes.map(node => {
            if (node.id === nodeId) {
                return {
                    ...node,
                    data: {
                        ...node.data,
                        chatHistory: [...node.data.chatHistory, msg]
                    }
                };
            }
            return node;
        });
        set({ nodes });

        const updatedNode = nodes.find(n => n.id === nodeId);
        if (updatedNode) await db.saveNode(updatedNode);
    },

    addChatMessage: async (msg) => {
        set({ chats: [...get().chats, msg] });
        // TODO: Persist global chats if needed.
    },

    updateDocument: async (doc) => {
        await db.saveDocument(doc);
        set({ document: doc });
    },

    updateSettings: async (newSettings) => {
        const state = get();
        const updated = { ...state.settings, ...newSettings };
        await db.saveSettings(updated);
        set({ settings: updated });
    },

    setAnalysisConfig: (config) => {
        set({ analysisConfig: { ...get().analysisConfig, ...config } });
    },
}));
