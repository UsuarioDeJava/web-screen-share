using System;
using System.Collections.Generic;
internal static class FrameCadenceTest {
  private static void Check(bool value,string label){if(!value)throw new Exception(label);}
  // Fonte com quadros a cada `period` ms; sonda a cada 0,25 ms: espera média e máxima entre a
  // chegada e a seleção, quadros por segundo e a pior janela de 1 s.
  private static double[] Run(double period,double seconds){
    FrameCadence cadence=new FrameCadence(true);double next=7.3,latest=-1,waitSum=0,waitMax=0;int picked=0;List<double> picks=new List<double>();
    for(double now=0;now<seconds*1000;now+=0.25){
      while(next<=now){latest=next;next+=period;}
      if(latest>=0&&cadence.Ready(now,60)){double wait=now-latest;waitSum+=wait;waitMax=Math.Max(waitMax,wait);cadence.Selected(now,60);picks.Add(now);picked++;latest=-1;}
    }
    int worst=0,j=0;for(int k=0;k<picks.Count;k++){while(picks[k]-picks[j]>=1000)j++;worst=Math.Max(worst,k-j+1);}
    return new double[]{waitSum/picked,waitMax,picked/seconds,worst};
  }
  public static int Main(){
    try{
      FrameCadence cadence=new FrameCadence();int count=0;double previous=-1000,minGap=1000,maxGap=0;
      for(int now=0;now<4000;now+=16)if(cadence.Ready(now,30)){if(count>0){minGap=Math.Min(minGap,now-previous);maxGap=Math.Max(maxGap,now-previous);}cadence.Selected(now,30);previous=now;count++;}
      Check(count>=119&&count<=123,"30 FPS with 16 ms polling: "+count);Check(minGap>=32&&maxGap<=48,"bounded selection gaps");
      cadence=new FrameCadence();cadence.Selected(0,30);Check(cadence.Ready(1000,30),"late latest frame permitted");cadence.Selected(1000,30);Check(!cadence.Ready(1000,30)&&!cadence.Ready(1016,30)&&cadence.Ready(1034,30),"stall has no catchup debt");
      cadence=new FrameCadence();cadence.Selected(0,60);Check(cadence.Ready(1,60),"60 FPS path unchanged");cadence.Selected(1,60);
      cadence=new FrameCadence();cadence.Selected(0,30);cadence.Selected(10,60);Check(!cadence.Ready(20,30)&&cadence.Ready(44,30),"rate change uses last actual selection");
      cadence=new FrameCadence();Check(cadence.Ready(40,30)&&cadence.Ready(41,30),"empty source does not advance phase");cadence.Selected(41,30);Check(!cadence.Ready(60,30)&&cadence.Ready(75,30),"first selection anchors phase");
      cadence=new FrameCadence();cadence.Ready(100,30);int rejected=0;foreach(double now in new double[]{99,Double.NaN,Double.PositiveInfinity,-1})try{cadence.Ready(now,30);}catch(ArgumentException){rejected++;}try{cadence.Ready(101,0);}catch(ArgumentException){rejected++;}Check(rejected==5,"invalid clocks/rates rejected");
      cadence=new FrameCadence(true);int capped=0;for(int now=0;now<4000;now++)if(cadence.Ready(now,60)){cadence.Selected(now,60);capped++;}Check(capped>=242&&capped<=247,"event-driven capture caps near 60 FPS: "+capped);
      cadence=new FrameCadence(true);cadence.Selected(0,60);double until=cadence.UntilReady(1,60);Check(until>13&&until<15,"cadence exposes a real deadline: "+until);cadence.Selected(1000,60);Check(!cadence.Ready(1001,60)&&cadence.Ready(1017,60),"event-driven stall never catches up");
      // Tela de 60 Hz (um pouco acima ou abaixo de 60): o quadro sai na hora em que chega.
      foreach(double hz in new double[]{60.06,59.94,60.0,60.5}){double[] r=Run(1000/hz,30);Check(r[0]<0.5&&r[1]<1,"60 Hz source waits "+hz+": "+r[0]+"/"+r[1]);}
      // Tela de alta taxa: limitada perto de 60, sem passar de 62 em nenhuma janela de 1 s.
      foreach(double hz in new double[]{120,144,165,240}){double[] r=Run(1000/hz,30);Check(r[2]>=59&&r[2]<=61.5&&r[3]<=62,"high refresh capped "+hz+": "+r[2]+" fps, worst "+r[3]);Check(r[1]<=1000/hz+0.5,"high refresh frame age "+hz+": "+r[1]);}
      Console.WriteLine("{\"passed\":10,\"framesInFourSecondsAt16msPoll\":"+count+",\"eventSelectionsAt60\":"+capped+",\"minimumGapMs\":"+minGap+",\"maximumGapMs\":"+maxGap+"}");return 0;
    }catch(Exception error){Console.Error.WriteLine(error);return 1;}
  }
}
