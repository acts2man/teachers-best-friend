"use client";
import {createContext,useContext} from "react";
import type {Workspace,Classroom,Standard,Student,Assessment} from "@/lib/teacher-types";
import type {Quota} from "@/lib/quota-client";
export type WritingSaveResult={ok:true;revision:number;workspace:Workspace}|{ok:false;reason:"locked"|"conflict"|"error"};
export type TeacherContextType={w:Workspace;classroom:Classroom;students:Student[];assessments:Assessment[];catalog:Standard[];loaded:boolean;busy:boolean;aiReady:boolean;readOnly:boolean;quota:Quota|null;refreshQuota:()=>void;save:(next:Workspace,message?:string)=>Promise<boolean>;saveWriting:(next:Workspace,sendRevision:number,message?:string)=>Promise<WritingSaveResult>;latestSaved:()=>{workspace:Workspace;revision:number};reload:()=>Promise<void>;go:(url:string)=>void};
export const TeacherContext=createContext<TeacherContextType>(null!);
export function useTeacher(){return useContext(TeacherContext)}
