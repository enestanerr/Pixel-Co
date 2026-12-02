export interface User {
  id: number;
  email: string;
  displayName: string;
  createdAt: string;
}

export interface Note {
  id: number;
  userId: number;
  title: string;
  body: string;
  tags: string[];
  createdAt: string;
}

export interface NewNote {
  userId: number;
  title: string;
  body: string;
  tags?: string[];
}

export interface ApiError {
  error: string;
}
