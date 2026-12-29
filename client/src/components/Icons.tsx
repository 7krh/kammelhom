import React from 'react';

/**
 * Every small icon of the game, cut from one piece of leather: solid, with round corners and a Sadu diamond where a hole is needed.
 * 24 x 24 and one colour, the text's own. The back or far part is lighter (`tone`). `.icon` in look.css gives it its thin edge.
 */
export type IconType = React.FC<React.SVGProps<SVGSVGElement> & { size?: number }>;

const icon = (drawing: React.ReactNode, name = ''): IconType =>
  ({ size = 24, className = '', ...rest }) => (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      aria-hidden={rest['aria-label'] ? undefined : true}
      {...rest}
      className={`icon ${name} ${className}`}
    >
      {drawing}
    </svg>
  );

/** A solid piece. A hole is a shape inside the same path. */
const Piece: React.FC<{ d: string; tone?: boolean }> = ({ d, tone }) => (
  <path d={d} opacity={tone ? TONE : undefined} fill="currentColor" fillRule="evenodd" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" />
);
/** A strip. */
const Strip: React.FC<{ d: string; w?: number; tone?: boolean }> = ({ d, w = 2.8, tone }) => (
  <path d={d} opacity={tone ? TONE : undefined} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" />
);
const TONE = 0.55;

const SPEAKER = <Piece d="M3 9.2h3.6L11.8 5v14l-5.2-4.2H3z" />;
const BUBBLE = 'M4.6 3.8h14.8a1.6 1.6 0 0 1 1.6 1.6v9.8a1.6 1.6 0 0 1-1.6 1.6h-8.2L6.4 20.8v-4H4.6a1.6 1.6 0 0 1-1.6-1.6V5.4a1.6 1.6 0 0 1 1.6-1.6z';
const PERSON = 'M12 3.2a3.7 3.7 0 1 1 0 7.4a3.7 3.7 0 1 1 0-7.4z';

// Sound, talking and faces
export const Volume2 = icon(<>{SPEAKER}<Strip w={2.4} d="M15.6 9a4.6 4.6 0 0 1 0 6" /><Strip w={2.4} tone d="M18.7 6a9 9 0 0 1 0 12" /></>);
export const Flame = icon(<><Piece d="M12.6 2.2c.6 3.4 5.4 5.6 5.4 10.4a6 6 0 0 1-12 0c0-2.4 1.2-3.8 2.2-5.2.4 1.4 1 2 1.8 2.4 0-3 .8-5.6 2.6-7.6zM12 11.2l2.4 3.2-2.4 3.2-2.4-3.2z" /><Strip w={2.4} tone d="M4.4 21.2h15.2" /></>);
export const VolumeX = icon(<>{SPEAKER}<Strip w={2.6} d="M16 9.4l5.2 5.2M21.2 9.4L16 14.6" /></>);
export const MessageSquare = icon(<Piece d={`${BUBBLE}M7.6 7.9l2.5 2.5-2.5 2.5-2.5-2.5zM12 7.9l2.5 2.5-2.5 2.5-2.5-2.5zM16.4 7.9l2.5 2.5-2.5 2.5-2.5-2.5z`} />);
export const MessageSquareQuote = icon(<Piece d={`${BUBBLE}M6.6 7.2h4.2v3.6L8.4 13.8H7l1-2.8H6.6zM13.2 7.2h4.2v3.6L15 13.8h-1.4l1-2.8h-1.4z`} />);
export const Smile = icon(<Piece d="M12 2.7a9.3 9.3 0 1 1 0 18.6a9.3 9.3 0 1 1 0-18.6zM8.6 6.1l2.5 3.4-2.5 3.4-2.5-3.4zM15.4 6.8l2 2.7-2 2.7-2-2.7zM6.4 13.6h11.2a5.7 5.2 0 0 1-11.2 0z" />);
export const Megaphone = icon(<><Piece d="M9.8 8.2L18.6 4v14L9.8 13.8z" /><Piece d="M3 8.2h3.6v5.6H3zM4.8 16.4h3.4l1 4.2H6z" /><Strip w={2.4} tone d="M21.8 9.4v3.2" /></>);
export const Mail = icon(<><Piece d="M3 9.2l9 5.6 9-5.6V19H3z" /><Piece tone d="M3.4 5h17.2L12 11.4z" /></>);
export const Inbox = icon(<><Piece d="M3 13.4h4.6l1.8 2.8h5.2l1.8-2.8H21v6.4H3z" /><Piece tone d="M6 4.2h12l2.4 6H15l-1.8 2.8h-2.4L9 10.2H3.6z" /></>);

// People
export const User = icon(<><Piece d={PERSON} /><Piece d="M4.4 20.6c0-4.6 3-7.2 7.6-7.2s7.6 2.6 7.6 7.2z" /></>);
export const Users = icon(<><Piece d="M9 4.6a3.4 3.4 0 1 1 0 6.8a3.4 3.4 0 1 1 0-6.8zM2.6 20c0-4 2.4-6.2 6.4-6.2s6.4 2.2 6.4 6.2z" /><Piece tone d="M16.2 4.8a3.2 3.2 0 1 1 0 6.2q1.2-3.1 0-6.2zM17.4 13.9c2.7.5 4.2 2.5 4.2 6.1H18.2q.2-3.7-1.9-5.7z" /></>);
export const CircleUserRound = icon(<Piece d="M12 2.7a9.3 9.3 0 1 1 0 18.6a9.3 9.3 0 1 1 0-18.6zM12 5.4a3.7 3.7 0 1 0 0 7.4a3.7 3.7 0 1 0 0-7.4zM5.8 17.4a8.4 8.4 0 0 0 12.4 0c-1.2-2-3.4-3-6.2-3s-5 1-6.2 3z" />);
export const Bot = icon(<><Piece d="M4.8 8.6h14.4v11H4.8zM9 10.6l2.8 3.5-2.8 3.5-2.8-3.5zM15 10.6l2.8 3.5-2.8 3.5-2.8-3.5z" /><Strip w={2.4} d="M12 8V4.2M1.7 12.6v3.2M22.3 12.6v3.2" /><Piece d="M12 2l1.6 1.6L12 5.2l-1.6-1.6z" /></>);
export const Crown = icon(<><Piece d="M3 6.6l4.9 4L12 4l4.1 6.6 4.9-4-1.7 9.2H4.7z" /><Strip w={2.6} tone d="M5.4 20h13.2" /></>);
export const Trophy = icon(<><Strip w={2.2} d="M6.6 5.2H2.8c0 3.6 1.6 5.6 4.8 6M17.4 5.2h3.8c0 3.6-1.6 5.6-4.8 6" /><Piece d="M6.9 3h10.2v6.6c0 3-2 5.2-5.1 5.2s-5.1-2.2-5.1-5.2zM12 4l3.1 4.4-3.1 4.4-3.1-4.4z" /><Strip w={2.6} d="M12 15v3.6" /><Piece d="M7.6 19h8.8v2H7.6z" /></>);

// Doors, keys and safety
export const LogOut = icon(<><Piece d="M3 3.2h8.4v17.6H3zM8.4 9l2.4 3-2.4 3-2.4-3z" /><Strip d="M14.8 12h6.2M18 8.4l3.6 3.6-3.6 3.6" /></>);
export const LogIn = icon(<><Piece d="M13.4 3.2H21v17.6h-7.6z" /><Strip d="M2.4 12h7M6 8.4L9.6 12 6 15.6" /></>);
export const DoorOpen = icon(<><Piece tone d="M15.6 4.6h3.2v15h-3.2z" /><Piece d="M4.8 5L12.6 2.8v18.4L4.8 19zM10 8.9l2.3 3.1-2.3 3.1-2.3-3.1z" /></>);
export const Lock = icon(<><Strip w={2.6} d="M7.8 9.4V7.2a4.2 4.2 0 0 1 8.4 0v2.2" /><Piece d="M4.6 10.4h14.8v10.2H4.6zM12 11.5l3 4-3 4-3-4z" /></>);
export const KeyRound = icon(<><Piece d="M8 10.2a5.5 5.5 0 1 1 0 11a5.5 5.5 0 1 1 0-11zM7.8 12.8l2.9 2.9-2.9 2.9-2.9-2.9z" /><Strip d="M12.2 11.6l8.4-8.4M17 7l3 3" /></>);
export const ShieldCheck = icon(<Piece d="M12 2.6l8.2 2.8v6.2c0 4.8-3 8-8.2 10-5.2-2-8.2-5.2-8.2-10V5.4zM18.4 8.7l-2.8-2.8-4.8 5.2-2.2-2.1-2.8 2.9 5.1 4.9z" />);
export const TriangleAlert = icon(<Piece d="M12 3.2l9.6 17H2.4zM9.7 7.6l1 7h2.6l1-7zM12 14.6l-2.3 2.3 2.3 2.3 2.3-2.3z" />);
export const LifeBuoy = icon(<><Strip w={5.4} tone d="M12 5.4a6.6 6.6 0 1 1 0 13.2a6.6 6.6 0 1 1 0-13.2z" /><path fill="none" stroke="currentColor" strokeWidth="6.6" d="M9.6 5.8a6.6 6.6 0 0 1 4.8 0M18.2 9.6a6.6 6.6 0 0 1 0 4.8M14.4 18.2a6.6 6.6 0 0 1-4.8 0M5.8 14.4a6.6 6.6 0 0 1 0-4.8" /></>);
export const Eye = icon(<><Piece d="M1.8 12C4.4 7.4 7.8 5 12 5s7.6 2.4 10.2 7c-2.6 4.6-6 7-10.2 7s-7.6-2.4-10.2-7zM12 6.9a5.1 5.1 0 1 0 0 10.2a5.1 5.1 0 1 0 0-10.2z" /><Piece d="M12 9.9l2.1 2.1-2.1 2.1-2.1-2.1z" /></>);
export const EyeOff = icon(<Strip w={2.6} d="M2.4 9c4.8 6.6 14.4 6.6 19.2 0M5 12.8l-1.9 2.6M9.7 14.6l-.8 3.2M14.3 14.6l.8 3.2M19 12.8l1.9 2.6" />);

// Things
export const Settings = icon(<Piece d="M10.4 5.5L10.7 2.2L13.3 2.2L13.6 5.5L15.5 6.3L18.0 4.2L19.8 6.0L17.7 8.5L18.5 10.4L21.8 10.7L21.8 13.3L18.5 13.6L17.7 15.5L19.8 18.0L18.0 19.8L15.5 17.7L13.6 18.5L13.3 21.8L10.7 21.8L10.4 18.5L8.5 17.7L6.0 19.8L4.2 18.0L6.3 15.5L5.5 13.6L2.2 13.3L2.2 10.7L5.5 10.4L6.3 8.5L4.2 6.0L6.0 4.2L8.5 6.3zM12 7.2l4.8 4.8-4.8 4.8-4.8-4.8z" />);
export const Palette = icon(<Piece d="M12 2.8a9.2 9.2 0 1 0 0 18.4c2 0 2.6-1.4 1.9-2.9-.8-1.7.2-3 2-3h2c2.1 0 3.3-1.4 3.3-3.5 0-5-4.1-9-9.2-9zM6.8 10.3l2.6 2.6-2.6 2.6-2.6-2.6zM9.4 5.1l2.6 2.6-2.6 2.6-2.6-2.6zM14.8 4.9l2.6 2.6-2.6 2.6-2.6-2.6z" />);
export const Spade = icon(<Piece d="M12 2.4c-1.8 3.7-8.8 7.3-8.8 12.3 0 2.8 2.1 4.5 4.5 4.5 1.4 0 2.4-.6 3.1-1.5-.2 1.6-1.2 2.8-2.8 3.7h8c-1.6-.9-2.6-2.1-2.8-3.7.7.9 1.7 1.5 3.1 1.5 2.4 0 4.5-1.7 4.5-4.5 0-5-7-8.6-8.8-12.3z" />);
export const Layers = icon(<><Piece d="M12 2.8l9 4.6-9 4.6-9-4.6z" /><Strip w={2.2} d="M3 12.2l9 4.6 9-4.6" /><Strip w={2.2} tone d="M3 16.6l9 4.6 9-4.6" /></>);
export const Pointer = icon(<Piece d="M8 14.2V4.7a1.9 1.9 0 0 1 3.8 0v5l6 1.2c1.7.3 2.6 1.4 2.4 3.1l-.6 4.2c-.2 1.7-1.2 2.8-2.8 2.8H11c-1.4 0-2.4-.5-3.2-1.6l-3.6-4.8c-.9-1.3.7-2.7 2-1.8z" />);
export const Clock = icon(<Piece d="M12 2.7a9.3 9.3 0 1 1 0 18.6a9.3 9.3 0 1 1 0-18.6zM10.2 6v7.2l4.9 3 1.9-3-3.2-2V6z" />);
export const Hourglass = icon(<><Strip w={2.6} d="M5.6 3.4h12.8M5.6 20.6h12.8" /><Piece tone d="M7.6 6.6h8.8L12 11.4z" /><Piece d="M12 12.6l4.4 4.8H7.6z" /></>);
export const History = icon(<><Strip w={2.6} d="M5 7.4a8.6 8.6 0 1 1-1.5 5.8M12.2 8v4.4l3 1.8" /><Piece d="M3.4 3.4v5.8h5.8z" /></>);
export const BookOpen = icon(<><Piece d="M2.8 5c3-.9 5.8-.6 7.9.8v14c-2.1-1.4-4.9-1.7-7.9-.8z" /><Piece tone d="M21.2 5c-3-.9-5.8-.6-7.9.8v14c2.1-1.4 4.9-1.7 7.9-.8z" /></>);
export const PenLine = icon(<><Piece d="M15.4 3.6l4 4L8.6 18.4l-5.2 1.2 1.2-5.2z" /><Strip w={2.6} tone d="M13.6 20.4h7.2" /></>);
export const Flag = icon(<><Strip w={2.6} d="M4.6 3v18.4" /><Piece d="M7.8 4.4c4-1.6 7 1.6 13 0v9.4c-6 1.6-9-1.6-13 0z" /></>);
export const FlaskConical = icon(<><Strip w={2.4} d="M8.4 3h7.2" /><Piece tone d="M10.2 5.4h3.6v4l1.6 2.8H8.6l1.6-2.8z" /><Piece d="M7.4 14.2h9.2l3 5.2c.4.8 0 1.4-.8 1.4H5.2c-.8 0-1.2-.6-.8-1.4z" /></>);
export const Trash2 = icon(<><Strip w={2.6} d="M4 6h16M9.4 3h5.2" /><Piece d="M5.6 9.6h12.8l-1 11.2H6.6zM8.9 11.6l.4 7.2h1.6v-7.2zM15.1 11.6l-.4 7.2h-1.6v-7.2z" /></>);

// Sharing and moving
export const Copy = icon(<><Strip w={2.4} tone d="M15.4 3.6H5a1.4 1.4 0 0 0-1.4 1.4v10.4" /><Piece d="M8.4 8.4h12.2v12.2H8.4z" /></>);
export const Link = icon(<g transform="rotate(-45 12 12)"><Strip w={2.8} d="M9.4 7.8H6.2a4.2 4.2 0 0 0 0 8.4h3.2M14.6 7.8h3.2a4.2 4.2 0 0 1 0 8.4h-3.2M9 12h6" /></g>);
export const Share2 = icon(<><Strip w={2.2} tone d="M17.6 5.4L6 12l11.6 6.6" /><Piece d="M6 9.2L8.8 12 6 14.8 3.2 12zM17.6 2.6l2.8 2.8-2.8 2.8-2.8-2.8zM17.6 15.8l2.8 2.8-2.8 2.8-2.8-2.8z" /></>);
export const Download = icon(<><Strip d="M12 3.2v11M7.4 10l4.6 4.6 4.6-4.6" /><Strip tone d="M4 20h16" /></>);
export const Search = icon(<><Strip w={3} d="M10.4 3.8a6.6 6.6 0 1 1 0 13.2a6.6 6.6 0 1 1 0-13.2z" /><Strip w={3.8} d="M16.4 16.4l4 4" /></>);
export const Plus = icon(<Strip w={3.6} d="M12 4.4v15.2M4.4 12h15.2" />);
/** Its class tells pressFeedback.ts that the button closes something. */
export const X = icon(<Strip w={3.4} d="M5.8 5.8l12.4 12.4M18.2 5.8L5.8 18.2" />, 'icon-x');
export const Check = icon(<Strip w={3.6} d="M4.4 12.8l5 5L19.6 7" />);
export const List = icon(<><Piece d="M4.4 3.6L6.2 5.4 4.4 7.2 2.6 5.4zM4.4 10.2L6.2 12l-1.8 1.8L2.6 12zM4.4 16.8l1.8 1.8-1.8 1.8-1.8-1.8z" /><Strip d="M11 5.4h10M11 12h10M11 18.6h10" /></>);
export const RotateCcw = icon(<><Strip d="M5.2 7.6a8.4 8.4 0 1 1-1.4 6" /><Piece d="M3.4 3.2v6h6z" /></>);
export const Undo2 = icon(<><Strip d="M9 8.2h5.8a5.4 5.4 0 0 1 0 10.8H8" /><Piece d="M8.6 3.2v10L3 8.2z" /></>);
export const RefreshCw = icon(<><Strip w={2.6} d="M4 10.6a8.2 8.2 0 0 1 13.8-4.2M20 13.4a8.2 8.2 0 0 1-13.8 4.2" /><Piece d="M20.2 3v6h-6zM3.8 21v-6h6z" /></>);
export const LoaderCircle = icon(<><Strip w={3.2} tone d="M12 3.8a8.2 8.2 0 1 1 0 16.4a8.2 8.2 0 1 1 0-16.4z" /><Strip w={3.2} d="M12 3.8a8.2 8.2 0 0 1 8.2 8.2" /></>);
export const ArrowUp = icon(<Strip w={3.2} d="M12 20V4.6M5.6 11L12 4.6 18.4 11" />);
export const ArrowDown = icon(<Strip w={3.2} d="M12 4v15.4M5.6 13l6.4 6.4 6.4-6.4" />);
export const ArrowRight = icon(<Strip w={3.2} d="M4 12h15.4M13 5.6l6.4 6.4-6.4 6.4" />);
export const ChevronDown = icon(<Strip w={3.4} d="M5.4 8.8l6.6 6.6 6.6-6.6" />);
export const ChevronLeft = icon(<Strip w={3.4} d="M15.2 5.4L8.6 12l6.6 6.6" />);
export const ChevronRight = icon(<Strip w={3.4} d="M8.8 5.4l6.6 6.6-6.6 6.6" />);

// Playing back
export const Play = icon(<Piece d="M6.6 4l13 8-13 8z" />);
export const Pause = icon(<Piece d="M5.6 4.2h4v15.6h-4zM14.4 4.2h4v15.6h-4z" />);
export const SkipBack = icon(<><Strip w={3} d="M5 5v14" /><Piece d="M19.6 4.8v14.4L9 12z" /></>);
export const SkipForward = icon(<><Strip w={3} d="M19 5v14" /><Piece d="M4.4 4.8v14.4L15 12z" /></>);
